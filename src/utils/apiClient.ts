import { getToken } from './auth';

const EID = 'kd-9400001143556';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/enterprises/${EID}${path}`, {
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
  cashflowOpening: () => request<{ items: { item: string; row_no: string; amount: number }[] }>('/cashflow/opening'),
  recycle: () => request<{ items: RecycleRow[] }>('/recycle'),
  restore: (id: number) => request(`/recycle/${id}/restore`, { method: 'POST' }),
  purge: (id: number) => request(`/recycle/${id}`, { method: 'DELETE' }),
  audit: (limit = 100) => request<{ items: any[] }>(`/audit?limit=${limit}`),
};
