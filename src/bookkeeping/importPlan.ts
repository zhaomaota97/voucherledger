import type { Invoice, Voucher } from './types';
import type { AccountRow } from './accounts';
import { generateVouchers } from './utils';

/** 一次发票导入的「计划」：先算清楚会新增什么、会生成什么，再让用户确认 */
export interface ImportPlan {
  fileName: string;
  /** 去重后真正会新增的发票 */
  fresh: Invoice[];
  /** 文件里重复（已导入过）的发票数 */
  duplicates: number;
  /** 没有命中模板、需要人工确认的发票 */
  needsReview: Invoice[];
  /** 能直接生成凭证的发票 */
  ready: Invoice[];
  /** 按现有凭证编号推算出的新凭证 */
  vouchers: Voucher[];
  /** 新增发票价税合计 */
  totalAmount: number;
  /** 按模板分组统计 */
  byTemplate: { template: string; count: number; total: number }[];
  /** 文件里没有新发票 */
  empty: boolean;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

const isNeedsReview = (invoice: Invoice) =>
  invoice.status === 'needs_review' || invoice.templateName.startsWith('待确认');

export function buildImportPlan(
  fileName: string,
  parsed: Invoice[],
  existing: { invoices: Invoice[]; vouchers: Voucher[] },
  options: { accounts?: AccountRow[]; periodKey?: string } = {}
): ImportPlan {
  const existingNumbers = new Set(existing.invoices.map((invoice) => invoice.number));
  const fresh = parsed.filter((invoice) => !existingNumbers.has(invoice.number));
  const duplicates = parsed.length - fresh.length;

  if (!fresh.length) {
    return {
      fileName,
      fresh,
      duplicates,
      needsReview: [],
      ready: [],
      vouchers: [],
      totalAmount: 0,
      byTemplate: [],
      empty: true,
    };
  }

  const needsReview = fresh.filter(isNeedsReview);
  const ready = fresh.filter((invoice) => !isNeedsReview(invoice));
  const vouchers = generateVouchers(ready, existing.vouchers, options);

  const grouped = new Map<string, { count: number; total: number }>();
  fresh.forEach((invoice) => {
    const current = grouped.get(invoice.templateName) || { count: 0, total: 0 };
    current.count += 1;
    current.total = round2(current.total + invoice.total);
    grouped.set(invoice.templateName, current);
  });

  return {
    fileName,
    fresh,
    duplicates,
    needsReview,
    ready,
    vouchers,
    totalAmount: round2(fresh.reduce((sum, invoice) => sum + invoice.total, 0)),
    byTemplate: Array.from(grouped.entries())
      .map(([template, value]) => ({ template, count: value.count, total: value.total }))
      .sort((left, right) => right.count - left.count),
    empty: false,
  };
}

/** 确认后把计划写入数据：发票状态、凭证、发票与凭证的绑定 */
export function commitImportPlan(
  current: { invoices: Invoice[]; vouchers: Voucher[] },
  plan: ImportPlan
): { invoices: Invoice[]; vouchers: Voucher[] } {
  const voucherByInvoice = new Map<string, string>();
  plan.vouchers.forEach((voucher) => {
    voucher.invoiceIds.forEach((id) => voucherByInvoice.set(id, voucher.id));
  });

  return {
    invoices: [
      ...plan.fresh.map((invoice) => {
        const voucherId = voucherByInvoice.get(invoice.id);
        return voucherId
          ? { ...invoice, status: 'generated' as const, voucherId }
          : { ...invoice, status: invoice.status };
      }),
      ...current.invoices,
    ],
    vouchers: [...plan.vouchers, ...current.vouchers],
  };
}
