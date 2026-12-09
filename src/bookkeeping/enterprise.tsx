import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { initialInvoices, initialVouchers } from './mockData';
import type { Invoice, Voucher } from './types';
import { generateVouchers } from './utils';
import { loadState, saveState, clearState, type DataSet } from './storage';
import { defaultOpeningRows, mergeOpening, type OpeningRow } from './opening';
import type { WorkspaceScope } from '../routes';

export interface Enterprise {
  id: string;
  name: string;
  shortName: string;
  taxNo: string;
  period: string;
  standard: string;
}

export type BookkeepingData = DataSet;

export const enterprises: Enterprise[] = [
  { id: 'enterprise-1', name: '杭州澄明设计有限公司', shortName: '澄明设计', taxNo: '91330106MA2B0X8L2Q', period: '2026年11月', standard: '小企业会计准则' },
  { id: 'enterprise-2', name: '杭州木白文化创意有限公司', shortName: '木白文化', taxNo: '91330106MA2K1F7N8R', period: '2026年11月', standard: '小企业会计准则' },
  { id: 'enterprise-3', name: '杭州未央家居有限公司', shortName: '未央家居', taxNo: '91330108MA2J4T6P1W', period: '2026年11月', standard: '小企业会计准则' },
];

const makeBaseData = (): BookkeepingData => {
  const missing = initialInvoices.filter((invoice) => invoice.status !== 'generated');
  const created = generateVouchers(missing, initialVouchers);
  const voucherByInvoice = new Map<string, string>();
  created.forEach((voucher) => voucher.invoiceIds.forEach((id) => voucherByInvoice.set(id, voucher.id)));
  return {
    invoices: initialInvoices.map((invoice) => {
      const voucherId = voucherByInvoice.get(invoice.id);
      return voucherId ? { ...invoice, status: 'generated' as const, voucherId } : invoice;
    }),
    vouchers: [...created, ...initialVouchers],
  };
};

const takeData = (base: BookkeepingData, invoiceIds: string[]): BookkeepingData => {
  const invoices = base.invoices.filter((invoice) => invoiceIds.includes(invoice.id));
  const ids = new Set(invoices.map((invoice) => invoice.id));
  const vouchers = base.vouchers.filter((voucher) => !voucher.invoiceIds.length || voucher.invoiceIds.every((id) => ids.has(id)));
  return { invoices, vouchers };
};

const makeAllData = (): Record<string, BookkeepingData> => {
  const base = makeBaseData();
  return {
    'enterprise-1': base,
    'enterprise-2': takeData(base, ['inv-001', 'inv-002', 'inv-003', 'inv-004', 'inv-006']),
    'enterprise-3': takeData(base, ['inv-001', 'inv-003', 'inv-005', 'inv-007', 'inv-008']),
  };
};

/** 首次进入时读取本地存档；没有存档或存档损坏就从样例数据开始 */
const restored = loadState();

const initialEnterpriseId =
  restored && enterprises.some((item) => item.id === restored.enterpriseId)
    ? restored.enterpriseId
    : 'enterprise-1';

/** 机构级页面的路径前缀：直接打开这些地址时应进入全局配置空间 */
const GLOBAL_PREFIXES = ['/bookkeeping/templates', '/bookkeeping/data'];

const initialScope = (): WorkspaceScope => {
  if (restored?.scope) return restored.scope;
  const path = window.location.pathname;
  return GLOBAL_PREFIXES.some((prefix) => path.startsWith(prefix)) ? 'global' : 'enterprise';
};

const initialData = (): Record<string, BookkeepingData> => ({
  ...makeAllData(),
  ...(restored?.dataByEnterprise ?? {}),
});

interface EnterpriseContextValue {
  enterprises: Enterprise[];
  enterprise: Enterprise;
  /** 当前账套 id */
  enterpriseId: string;
  setEnterpriseId: (id: string) => void;
  /** 账套级 / 机构级 */
  scope: WorkspaceScope;
  setScope: (scope: WorkspaceScope) => void;
  data: BookkeepingData;
  updateData: (updater: (current: BookkeepingData) => BookkeepingData) => void;
  /** 当前账套的期初余额（已与默认期初合并） */
  opening: OpeningRow[];
  /** 保存期初余额 */
  setOpening: (rows: OpeningRow[]) => void;
  /** 全部账套的原始数据，供备份与导出使用 */
  allData: Record<string, BookkeepingData>;
  /** 从备份恢复全部账套数据 */
  restoreData: (
    next: Record<string, BookkeepingData>,
    options?: { enterpriseId?: string; scope?: WorkspaceScope }
  ) => void;
  /** 清空本地存档并恢复到初始样例数据 */
  resetToSeed: () => void;
  /** 最近一次存档时间 */
  savedAt: string;
}

const EnterpriseContext = createContext<EnterpriseContextValue | null>(null);

export function EnterpriseProvider({ children }: { children: React.ReactNode }) {
  const [enterpriseId, setEnterpriseIdState] = useState(initialEnterpriseId);
  const [scope, setScope] = useState<WorkspaceScope>(initialScope);
  const [dataByEnterprise, setDataByEnterprise] = useState(initialData);
  const [savedAt, setSavedAt] = useState(restored?.savedAt ?? '');

  const enterprise = enterprises.find((item) => item.id === enterpriseId) || enterprises[0];
  const data = dataByEnterprise[enterprise.id];

  // 任何数据、账套、空间变化都自动存档，刷新不丢
  useEffect(() => {
    saveState({ scope, enterpriseId, dataByEnterprise });
    setSavedAt(new Date().toISOString());
  }, [scope, enterpriseId, dataByEnterprise]);

  const value = useMemo<EnterpriseContextValue>(
    () => ({
      enterprises,
      enterprise,
      enterpriseId,
      setEnterpriseId: (id: string) => {
        setEnterpriseIdState(id);
        setScope('enterprise');
      },
      scope,
      setScope,
      data,
      opening: mergeOpening(defaultOpeningRows(), data?.opening),
      setOpening: (rows: OpeningRow[]) => {
        setDataByEnterprise((current) => ({
          ...current,
          [enterprise.id]: { ...current[enterprise.id], opening: rows },
        }));
      },
      updateData: (updater) => {
        setDataByEnterprise((current) => ({
          ...current,
          [enterprise.id]: updater(current[enterprise.id]),
        }));
      },
      allData: dataByEnterprise,
      restoreData: (next, options) => {
        setDataByEnterprise(next);
        if (options?.enterpriseId && enterprises.some((item) => item.id === options.enterpriseId)) {
          setEnterpriseIdState(options.enterpriseId);
        }
        if (options?.scope) setScope(options.scope);
      },
      resetToSeed: () => {
        clearState();
        setDataByEnterprise(makeAllData());
        setEnterpriseIdState('enterprise-1');
        setScope('enterprise');
      },
      savedAt,
    }),
    [data, enterprise, scope, savedAt, dataByEnterprise]
  );

  return <EnterpriseContext.Provider value={value}>{children}</EnterpriseContext.Provider>;
}

export function useEnterprise() {
  const context = useContext(EnterpriseContext);
  if (!context) throw new Error('useEnterprise must be used inside EnterpriseProvider');
  return context;
}
