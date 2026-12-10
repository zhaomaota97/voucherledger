/** 票据凭证模板 → 记账凭证 的生成引擎（规则来自账无忧 /gl/acctrule）。 */

export interface InvoiceAmounts {
  /** 不含税金额 */
  amount: number;
  /** 税额 */
  tax: number;
  /** 价税合计 */
  total: number;
}

export interface TemplateEntry {
  seq?: number;
  dc: number; // 1 借 / -1 贷
  accountNumber: string;
  accountName: string;
  amountSource?: number;
  amountSourceName?: string;
  fabstract?: string;
}

export interface TicketTemplate {
  id: number;
  ticket_type: string;
  seq: number;
  settle_type: string;
  biz_type: string;
  summary_template: string;
  entries: TemplateEntry[];
}

export interface VoucherLine {
  summary: string;
  subject: string;
  accountNumber: string;
  debit: number;
  credit: number;
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/** 取数来源：1 金额 / 2 税额 / 3 合计金额 / 69 -金额 / 其余按金额兜底 */
export function resolveAmount(source: number | string | undefined, a: InvoiceAmounts): number {
  switch (Number(source)) {
    case 1:
      return a.amount;
    case 2:
      return a.tax;
    case 3:
      return a.total;
    case 69:
      return -a.amount;
    default:
      return a.amount;
  }
}

export interface BuiltVoucher {
  lines: VoucherLine[];
  debit: number;
  credit: number;
  balanced: boolean;
}

/** 按模板生成凭证分录；同一模板内多条分录共享同一张发票数据 */
export function buildVoucherFromTemplate(
  template: TicketTemplate,
  amounts: InvoiceAmounts,
  summary?: string
): BuiltVoucher {
  const lines: VoucherLine[] = (template.entries || []).map((e) => {
    const value = round2(resolveAmount(e.amountSource, amounts));
    const isDebit = Number(e.dc) === 1;
    return {
      summary: e.fabstract || summary || template.summary_template || '',
      subject: `${e.accountNumber} ${e.accountName}`,
      accountNumber: e.accountNumber,
      debit: isDebit ? Math.abs(value) : 0,
      credit: isDebit ? 0 : Math.abs(value),
    };
  });
  const debit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const credit = round2(lines.reduce((s, l) => s + l.credit, 0));
  return { lines, debit, credit, balanced: Math.abs(debit - credit) < 0.005 };
}

/** 按 票据类型 / 结算方式 / 业务类型 匹配模板，先精确后退化 */
export function matchTemplate(
  templates: TicketTemplate[],
  ticketType: string,
  settleType: string,
  bizType: string
): TicketTemplate | null {
  const list = templates.filter((t) => String(t.ticket_type) === String(ticketType));
  const exact = list.find((t) => t.settle_type === settleType && t.biz_type === bizType);
  if (exact) return exact;
  const byBiz = list.find((t) => t.biz_type === bizType);
  if (byBiz) return byBiz;
  const bySettle = list.find((t) => t.settle_type === settleType);
  if (bySettle) return bySettle;
  return list[0] || null;
}
