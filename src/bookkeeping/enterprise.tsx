import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { initialInvoices, initialVouchers } from './mockData';
import type { Enterprise, TaxpayerType } from './types';
import { generateVouchers } from './utils';
import { loadState, saveState, clearState, type DataSet } from './storage';
import { defaultOpeningRows, emptyOpeningRows, mergeOpening, type OpeningRow } from './opening';
import type { WorkspaceScope } from '../routes';

export type BookkeepingData = DataSet;
export type { Enterprise };

const seedEnterprises: Enterprise[] = [
  {
    id: 'enterprise-1',
    name: '杭州澄明设计有限公司',
    shortName: '澄明设计',
    taxNo: '91330106MA2B0X8L2Q',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'general',
  },
  {
    id: 'enterprise-2',
    name: '杭州木白文化创意有限公司',
    shortName: '木白文化',
    taxNo: '91330106MA2K1F7N8R',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'general',
  },
  {
    id: 'enterprise-3',
    name: '杭州未央家居有限公司',
    shortName: '未央家居',
    taxNo: '91330108MA2J4T6P1W',
    period: '2026年11月',
    standard: '小企业会计准则',
    taxpayerType: 'small',
  },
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
  const vouchers = base.vouchers.filter(
    (voucher) => !voucher.invoiceIds.length || voucher.invoiceIds.every((id) => ids.has(id))
  );
  return { invoices, vouchers };
};

let seedCache: Record<string, BookkeepingData> | null = null;
/** 样例账套的数据只在首次用到时生成一次 */
const seedData = (): Record<string, BookkeepingData> => {
  if (!seedCache) {
    const base = makeBaseData();
    seedCache = {
      'enterprise-1': base,
      'enterprise-2': takeData(base, ['inv-001', 'inv-002', 'inv-003', 'inv-004', 'inv-006']),
      'enterprise-3': takeData(base, ['inv-001', 'inv-003', 'inv-005', 'inv-007', 'inv-008']),
    };
  }
  return seedCache;
};

const emptyData = (): BookkeepingData => ({ invoices: [], vouchers: [] });

const restored = loadState();

const initialList: Enterprise[] =
  restored?.enterprises && restored.enterprises.length ? restored.enterprises : seedEnterprises;

const initialEnterpriseId =
  restored && initialList.some((item) => item.id === restored.enterpriseId)
    ? restored.enterpriseId
    : initialList[0].id;

/** 机构级页面的路径前缀：直接打开这些地址时应进入全局配置空间 */
const GLOBAL_PREFIXES = ['/bookkeeping/templates', '/bookkeeping/data', '/bookkeeping/enterprise'];

const initialScope = (): WorkspaceScope => {
  if (restored?.scope) return restored.scope;
  const path = window.location.pathname;
  return GLOBAL_PREFIXES.some((prefix) => path.startsWith(prefix)) ? 'global' : 'enterprise';
};

const initialData = (): Record<string, BookkeepingData> => {
  const seeded = seedData();
  const result: Record<string, BookkeepingData> = {};
  initialList.forEach((item) => {
    result[item.id] = restored?.dataByEnterprise[item.id] ?? seeded[item.id] ?? emptyData();
  });
  return result;
};

export interface NewEnterpriseInput {
  name: string;
  shortName: string;
  taxNo: string;
  taxpayerType: TaxpayerType;
  standard: string;
  period: string;
  opening?: OpeningRow[];
}

interface EnterpriseContextValue {
  enterprises: Enterprise[];
  enterprise: Enterprise;
  /** 当前账套 id */
  enterpriseId: string;
  setEnterpriseId: (id: string) => void;
  /** 新建客户（建账） */
  addEnterprise: (input: NewEnterpriseInput) => Enterprise;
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
    options?: { enterpriseId?: string; scope?: WorkspaceScope; enterprises?: Enterprise[] }
  ) => void;
  /** 清空本地存档并恢复到初始样例数据 */
  resetToSeed: () => void;
  /** 最近一次存档时间 */
  savedAt: string;
}

const EnterpriseContext = createContext<EnterpriseContextValue | null>(null);

export function EnterpriseProvider({ children }: { children: React.ReactNode }) {
  const [enterpriseList, setEnterpriseList] = useState<Enterprise[]>(initialList);
  const [enterpriseId, setEnterpriseIdState] = useState(initialEnterpriseId);
  const [scope, setScope] = useState<WorkspaceScope>(initialScope);
  const [dataByEnterprise, setDataByEnterprise] = useState(initialData);
  const [savedAt, setSavedAt] = useState(restored?.savedAt ?? '');

  const enterprise = enterpriseList.find((item) => item.id === enterpriseId) || enterpriseList[0];
  const data = dataByEnterprise[enterprise.id] ?? emptyData();

  // 任何数据、账套、空间变化都自动存档，刷新不丢
  useEffect(() => {
    saveState({ scope, enterpriseId, dataByEnterprise, enterprises: enterpriseList });
    setSavedAt(new Date().toISOString());
  }, [scope, enterpriseId, dataByEnterprise, enterpriseList]);

  const value = useMemo<EnterpriseContextValue>(
    () => ({
      enterprises: enterpriseList,
      enterprise,
      enterpriseId,
      setEnterpriseId: (id: string) => {
        setEnterpriseIdState(id);
        setScope('enterprise');
      },
      addEnterprise: (input: NewEnterpriseInput) => {
        const id = `ent-${Date.now().toString(36)}`;
        const created: Enterprise = {
          id,
          name: input.name.trim(),
          shortName: input.shortName.trim() || input.name.trim().slice(0, 4),
          taxNo: input.taxNo.trim(),
          period: input.period,
          standard: input.standard,
          taxpayerType: input.taxpayerType,
        };
        setEnterpriseList((current) => [...current, created]);
        setDataByEnterprise((current) => ({
          ...current,
          [id]: { ...emptyData(), opening: input.opening ?? emptyOpeningRows() },
        }));
        setEnterpriseIdState(id);
        setScope('enterprise');
        return created;
      },
      scope,
      setScope,
      data,
      updateData: (updater) => {
        setDataByEnterprise((current) => ({
          ...current,
          [enterprise.id]: updater(current[enterprise.id] ?? emptyData()),
        }));
      },
      opening: mergeOpening(defaultOpeningRows(), data?.opening),
      setOpening: (rows: OpeningRow[]) => {
        setDataByEnterprise((current) => ({
          ...current,
          [enterprise.id]: { ...(current[enterprise.id] ?? emptyData()), opening: rows },
        }));
      },
      allData: dataByEnterprise,
      restoreData: (next, options) => {
        setDataByEnterprise(next);
        if (options?.enterprises?.length) setEnterpriseList(options.enterprises);
        if (options?.enterpriseId && (options.enterprises ?? enterpriseList).some((item) => item.id === options.enterpriseId)) {
          setEnterpriseIdState(options.enterpriseId);
        }
        if (options?.scope) setScope(options.scope);
      },
      resetToSeed: () => {
        clearState();
        seedCache = null;
        const seeded = seedData();
        const list = [...seedEnterprises];
        const reset: Record<string, BookkeepingData> = {};
        list.forEach((item) => {
          reset[item.id] = seeded[item.id] ?? emptyData();
        });
        setEnterpriseList(list);
        setDataByEnterprise(reset);
        setEnterpriseIdState(list[0].id);
        setScope('enterprise');
      },
      savedAt,
    }),
    [data, enterprise, enterpriseId, enterpriseList, scope, savedAt, dataByEnterprise]
  );

  return <EnterpriseContext.Provider value={value}>{children}</EnterpriseContext.Provider>;
}

export function useEnterprise() {
  const context = useContext(EnterpriseContext);
  if (!context) throw new Error('useEnterprise must be used inside EnterpriseProvider');
  return context;
}
