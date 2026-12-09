export type PageKey = 'dashboard' | 'invoices' | 'ledger' | 'review' | 'reports';

export type InvoiceDirection = 'input' | 'output';
export type InvoiceStatus = 'pending' | 'needs_review' | 'generated';
export type VoucherStatus = 'draft' | 'review' | 'approved';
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
  id: string;
  summary: string;
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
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
}
