import React, { createContext, useContext, useMemo, useState } from 'react';
import { initialInvoices, initialVouchers } from './mockData';
import type { Invoice, Voucher } from './types';
import { generateVouchers } from './utils';
import type { WorkspaceScope } from '../routes';

export interface Enterprise {
  id: string;
  name: string;
  shortName: string;
  taxNo: string;
  period: string;
  standard: string;
}

export interface BookkeepingData {
  invoices: Invoice[];
  vouchers: Voucher[];
}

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

const makeAllData = () => {
  const base = makeBaseData();
  return {
    'enterprise-1': base,
    'enterprise-2': takeData(base, ['inv-001', 'inv-002', 'inv-003', 'inv-004', 'inv-006']),
    'enterprise-3': takeData(base, ['inv-001', 'inv-003', 'inv-005', 'inv-007', 'inv-008']),
  };
};

interface EnterpriseContextValue {
  enterprises: Enterprise[];
  enterprise: Enterprise;
  setEnterpriseId: (id: string) => void;
  /** 账套级 / 机构级 */
  scope: WorkspaceScope;
  setScope: (scope: WorkspaceScope) => void;
  data: BookkeepingData;
  updateData: (updater: (current: BookkeepingData) => BookkeepingData) => void;
}

const EnterpriseContext = createContext<EnterpriseContextValue | null>(null);

export function EnterpriseProvider({ children }: { children: React.ReactNode }) {
  const [enterpriseId, setEnterpriseId] = useState('enterprise-1');
  // 直接打开机构级页面（如凭证模板）时，默认进入全局配置空间
  const [scope, setScope] = useState<WorkspaceScope>(() =>
    window.location.pathname.startsWith('/bookkeeping/templates') ? 'global' : 'enterprise'
  );
  const [dataByEnterprise, setDataByEnterprise] = useState(makeAllData);
  const enterprise = enterprises.find((item) => item.id === enterpriseId) || enterprises[0];
  const data = dataByEnterprise[enterprise.id];

  const value = useMemo<EnterpriseContextValue>(
    () => ({
      enterprises,
      enterprise,
      setEnterpriseId: (id: string) => {
        setEnterpriseId(id);
        setScope('enterprise');
      },
      scope,
      setScope,
      data,
      updateData: (updater) => {
        setDataByEnterprise((current) => ({
          ...current,
          [enterprise.id]: updater(current[enterprise.id]),
        }));
      },
    }),
    [data, enterprise, scope]
  );

  return <EnterpriseContext.Provider value={value}>{children}</EnterpriseContext.Provider>;
}

export function useEnterprise() {
  const context = useContext(EnterpriseContext);
  if (!context) throw new Error('useEnterprise must be used inside EnterpriseProvider');
  return context;
}
