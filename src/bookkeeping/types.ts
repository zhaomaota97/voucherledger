export type PageKey = 'dashboard' | 'invoices' | 'ledger' | 'review' | 'reports';

/** 纳税人类型：小规模 / 一般纳税人 */
export type TaxpayerType = 'small' | 'general';

/** 账套（一个客户公司的一整套账） */
export interface Enterprise {
  id: string;
  name: string;
  shortName: string;
  taxNo: string;
  /** 当前会计期间，如「2026年11月」 */
  period: string;
  /** 会计准则 */
  standard: string;
  taxpayerType?: TaxpayerType;
}

export type InvoiceDirection = 'input' | 'output';
export type InvoiceStatus = 'pending' | 'needs_review' | 'generated';
export type VoucherStatus = 'draft' | 'audited' | 'posted';
export type VoucherSource = 'invoice' | 'manual' | 'closing';

export interface InvoiceLine {
  id: string;
  description: string;
  amount: number;
  tax: number;
  total: number;
  taxRate: number;
}

export interface Invoice {
  id: string;
  number: string;
  date: string;
  type: string;
  direction: InvoiceDirection;
  counterparty: string;
  amount: number;
  tax: number;
  total: number;
  taxRate: number;
  lines: InvoiceLine[];
  status: InvoiceStatus;
  templateName: string;
  voucherId?: string;
}

export interface VoucherEntry {
  /** 手工指定的现金流量项目（优先于按科目推断） */
  cashflowItem?: string;
  /** 数量金额核算 */
  qty?: number;
  price?: number;
  /** 外币核算 */
  currency?: string;
  amountFx?: number;
  rate?: number;
  id: string;
  summary: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

/** 凭证附件：原始凭证影像（发票、回单、合同等） */
export interface VoucherAttachment {
  id: string;
  name: string;
  /** MIME 类型，如 image/png、application/pdf */
  mime: string;
  /** 字节数 */
  size: number;
  /** data URL（图片可直接预览） */
  dataUrl: string;
  uploadedAt: string;
}

export interface Voucher {
  id: string;
  number: string;
  date: string;
  summary: string;
  status: VoucherStatus;
  source: VoucherSource;
  templateName: string;
  invoiceIds: string[];
  entries: VoucherEntry[];
  createdAt: string;
  /** 原始凭证影像 */
  attachments?: VoucherAttachment[];
}
