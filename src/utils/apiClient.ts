import { getToken } from './auth';

// 当前账套 id：由 useEnterprise 在切换账套时注入，避免写死导致切客户后串账
const DEFAULT_EID = 'kd-9400001143556';
let currentEid = DEFAULT_EID;

export function setApiEnterpriseId(id: string) {
  if (id) currentEid = id;
}

export function getApiEnterpriseId() {
  return currentEid;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/enterprises/${currentEid}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(text || `请求失败 (${res.status})`);
  }
  return (await res.json()) as T;
}

export interface VoucherTemplateRow {
  id: number;
  category: string;
  name: string;
  summary_template: string;
  entries: any[];
  enabled: boolean;
  version: string;
}

export interface TicketTemplateRow {
  id: number;
  ticket_type: string;
  seq: number;
  settle_type: string;
  biz_type: string;
  summary_template: string;
  entries: any[];
}

export interface CashflowItemRow {
  account_code: string;
  account_name: string;
  main_item: string;
  schedule_item: string;
  inflow_flag: string;
  outflow_flag: string;
}

export interface RecycleRow {
  id: number;
  number: string;
  date: string;
  summary: string;
  deleted_at: string | null;
  entries: number;
  amount: number;
}

export const enterpriseApi = {
  templates: () => request<{ items: VoucherTemplateRow[] }>('/templates'),
  createVoucherTemplate: (body: any) =>
    request<{ id: number }>('/templates', { method: 'POST', body: JSON.stringify(body) }),
  updateVoucherTemplate: (id: number, body: any) =>
    request(`/templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteVoucherTemplate: (id: number) => request(`/templates/${id}`, { method: 'DELETE' }),
  ticketTemplates: () => request<{ items: TicketTemplateRow[] }>('/ticket-templates'),
  createTicketTemplate: (body: any) =>
    request<{ id: number }>('/ticket-templates', { method: 'POST', body: JSON.stringify(body) }),
  updateTicketTemplate: (id: number, body: any) =>
    request(`/ticket-templates/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  deleteTicketTemplate: (id: number) => request(`/ticket-templates/${id}`, { method: 'DELETE' }),
  ticketTypes: () => request<{ items: { code: string; category: string; name: string }[] }>('/ticket-types'),
  cashflowItems: () => request<{ items: CashflowItemRow[] }>('/cashflow/items'),
  summaries: () => request<{ items: string[] }>('/summaries'),
  saveSummaries: (items: string[], append = false) =>
    request<{ items: string[] }>('/summaries', { method: 'PUT', body: JSON.stringify({ items, append }) }),
  nextVoucherNumber: (period: string, word = '记') =>
    request<{ next: number; prefix: string }>(
      `/vouchers/next-number?period=${period}&word=${encodeURIComponent(word)}`
    ),
  cashflowItemNames: () => request<{ items: { name: string; group: string; dc: number }[] }>('/cashflow/item-names'),
  cashflowOpening: () => request<{ items: { item: string; row_no: string; amount: number }[] }>('/cashflow/opening'),
  recycle: () => request<{ items: RecycleRow[] }>('/recycle'),
  restore: (id: number) => request(`/recycle/${id}/restore`, { method: 'POST' }),
  purge: (id: number) => request(`/recycle/${id}`, { method: 'DELETE' }),
  audit: (limit = 100) => request<{ items: any[] }>(`/audit?limit=${limit}`),
  book: (period?: string) =>
    request<{ groups: any[]; count: number }>(`/book${period ? `?period=${encodeURIComponent(period)}` : ''}`),
  saveAsTemplate: async (voucherId: number, name: string, category = '日常支出') => {
    const token = getToken();
    const form = new FormData();
    form.append('name', name);
    form.append('category', category);
    const res = await fetch(`/api/enterprises/${currentEid}/vouchers/${voucherId}/save-as-template`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!res.ok) throw new Error((await res.text()) || `保存失败 ${res.status}`);
    return res.json();
  },
  attachments: () => request<{ items: any[] }>('/attachments'),
  deleteAttachment: (id: number) => request<{ ok: boolean }>(`/attachments/${id}`, { method: 'DELETE' }),
  linkAttachment: (id: number, voucherId: number | string | null) =>
    request<{ ok: boolean }>(`/attachments/${id}/link`, {
      method: 'PUT',
      body: JSON.stringify({ voucher_id: voucherId }),
    }),
  cloudReports: () => request<{ items: Record<string, any> }>('/cloud-reports'),
  reportTrial: (period: string, level = 1) =>
    request<{ rows: any[]; total: number }>(`/report/trial?period=${period}&from_level=${level}&to_level=${level}`),
  reportGeneral: (period: string) => request<{ rows: any[] }>(`/report/general?period=${period}`),
  reportDetail: (period: string, account: string) =>
    request<{ rows: any[]; beginBalance: number }>(`/report/detail?period=${period}&account=${account}`),
  reportMulticolumn: (period: string, parent: string) =>
    request<{ rows: any[]; columns: any[] }>(`/report/multicolumn?period=${period}&parent=${parent}`),
  periodStatus: () => request<{ closed: string[] }>('/periods'),
  closePeriod: (period: string) =>
    request('/periods/close', { method: 'POST', body: JSON.stringify({ period }) }),
  unclosePeriod: (period: string) =>
    request('/periods/unclose', { method: 'POST', body: JSON.stringify({ period }) }),
  printTemplates: () => request<{ config: any }>('/print-templates'),
  savePrintTemplates: (config: any) =>
    request<{ config: any }>('/print-templates', { method: 'PUT', body: JSON.stringify({ items: [config] }) }),
  settleTemplates: () => request<{ items: any[] }>('/settle-templates'),
  saveSettleTemplates: (items: any[]) =>
    request<{ items: any[] }>('/settle-templates', { method: 'PUT', body: JSON.stringify({ items }) }),
  currencies: () => request<{ items: any[] }>('/currencies'),
  saveCurrencies: (items: any[]) =>
    request<{ items: any[] }>('/currencies', { method: 'PUT', body: JSON.stringify({ items }) }),
  voucherWords: () => request<{ items: any[] }>('/voucher-words'),
  snapshots: () => request<{ items: any[] }>('/snapshots'),
  createSnapshot: (kind: string = 'manual') =>
    request<{ name: string; counts: any }>('/snapshots', { method: 'POST', body: JSON.stringify({ kind }) }),
  restoreSnapshot: (name: string) =>
    request<{ restored: string; safety_snapshot: string }>(
      `/snapshots/${encodeURIComponent(name)}/restore`,
      { method: 'POST', body: JSON.stringify({}) }
    ),
  setting: (key: string) =>
    request<{ key: string; value: any }>(`/settings/${encodeURIComponent(key)}`),
  saveSetting: (key: string, value: any) =>
    request<{ key: string; value: any }>(`/settings/${encodeURIComponent(key)}`, {
      method: 'PUT',
      body: JSON.stringify({ value }),
    }),
  saveVoucherWords: (items: any[]) =>
    request<{ items: any[] }>('/voucher-words', { method: 'PUT', body: JSON.stringify({ items }) }),
  uploadAttachment: async (voucherId: number | string, file: File) => {
    const token = getToken();
    const form = new FormData();
    form.append('file', file);
    const res = await fetch(`/api/enterprises/${currentEid}/vouchers/${encodeURIComponent(String(voucherId))}/attachments`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!res.ok) throw new Error((await res.text()) || `上传失败 ${res.status}`);
    return res.json();
  },
  uploadAttachmentsBatch: async (files: File[], voucherId?: number | string) => {
    const token = getToken();
    const form = new FormData();
    files.forEach((f) => form.append('files', f));
    if (voucherId) form.append('voucher_id', String(voucherId));
    const res = await fetch(`/api/enterprises/${currentEid}/attachments/batch`, {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : {},
      body: form,
    });
    if (!res.ok) throw new Error((await res.text()) || `上传失败 ${res.status}`);
    return res.json() as Promise<{
      results: { filename: string; matched: string; voucher?: string; id?: number; reason?: string }[];
    }>;
  },
};
