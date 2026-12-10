import { getToken } from './auth';

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/admin${path}`, {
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

export const adminApi = {
  stats: () => request<{ users: number; enterprises: number; vouchers: number }>('/stats'),
  users: () => request<{ items: any[] }>('/users'),
  patchUser: (id: number, body: Record<string, unknown>) =>
    request(`/users/${id}`, { method: 'PUT', body: JSON.stringify(body) }),
  settings: () => request<{ items: Record<string, unknown> }>('/settings'),
  putSetting: (key: string, value: Record<string, unknown>) =>
    request(`/settings/${key}`, { method: 'PUT', body: JSON.stringify(value) }),
  audit: (limit = 100) => request<{ items: any[] }>(`/audit?limit=${limit}`),
};
