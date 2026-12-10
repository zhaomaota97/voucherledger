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
  accountName: string;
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
      accountName: e.accountName,
      debit: isDebit ? Math.abs(value) : 0,
      credit: isDebit ? 0 : Math.abs(value),
    };
  });
  const debit = round2(lines.reduce((s, l) => s + l.debit, 0));
  const credit = round2(lines.reduce((s, l) => s + l.credit, 0));
  return { lines, debit, credit, balanced: Math.abs(debit - credit) < 0.005 };
}

/** 当前生效的模板集：由页面启动时从 API 载入并注册 */
let ACTIVE: TicketTemplate[] = [];

export function setActiveTemplates(list: TicketTemplate[]) {
  ACTIVE = Array.isArray(list) ? list : [];
}

export function getActiveTemplates(): TicketTemplate[] {
  return ACTIVE;
}

/** 从一张发票推断票据类型编码 */
export function inferTicketType(inv: {
  direction?: string;
  type?: string;
  templateName?: string;
  lines?: { description?: string }[];
}): string {
  const text = `${inv.type || ''} ${inv.templateName || ''} ${(inv.lines || [])
    .map((l) => l.description || '')
    .join(' ')}`;
  if (inv.direction === 'output') return '1001';
  if (/专票|专用发票/.test(text)) return '2002';
  if (/银行|手续费|利息|结息/.test(text)) return '3001';
  if (/办公|差旅|餐饮|交通|服务|运费|房租|水电|招待|通讯|修理|租赁/.test(text)) return '4001';
  return '2001';
}

/** 从发票推断结算方式（现金 / 往来结算） */
export function inferSettleType(inv: { templateName?: string; type?: string }): string {
  const text = `${inv.templateName || ''} ${inv.type || ''}`;
  return /现金|备用金/.test(text) ? '现金' : '往来结算';
}

/** 为一张发票挑选最合适的模板 */
export function pickTemplateForInvoice(inv: any): TicketTemplate | null {
  if (!ACTIVE.length) return null;
  const ticketType = inferTicketType(inv);
  const settle = inferSettleType(inv);
  const firstLine = (inv.lines && inv.lines[0] && inv.lines[0].description) || '';
  const biz = firstLine || inv.templateName || '';
  return matchTemplate(ACTIVE, ticketType, settle, biz);
}

/** 按模板生成分录（供 generateVouchers 使用），返回 null 表示无匹配模板 */
export function buildLinesForInvoice(inv: any): BuiltVoucher | null {
  const tpl = pickTemplateForInvoice(inv);
  if (!tpl) return null;
  const amounts = {
    amount: Number(inv.amount) || 0,
    tax: Number(inv.tax) || 0,
    total: Number(inv.total) || 0,
  };
  const built = buildVoucherFromTemplate(tpl, amounts, inv.counterparty ? `${inv.counterparty}` : '');
  return built.balanced ? built : null;
}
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
