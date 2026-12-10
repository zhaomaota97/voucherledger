import type { StoredState } from './storage';
import { getToken } from '@/utils/auth';

const ENDPOINT = '/api/state';
// 账套大时整包序列化较慢（1062 张凭证约需数秒），超时给足
const TIMEOUT = 30000;

const authHeaders = (extra?: HeadersInit): HeadersInit => {
  const token = getToken();
  return {
    ...(extra || {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
};

const request = async (init?: RequestInit): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    return await fetch(ENDPOINT, {
      ...init,
      headers: authHeaders(init?.headers),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }
};

/**
 * 从本地服务读取存档。
 * 服务没启动、超时、返回异常时一律返回 null，前端回落 localStorage。
 */
export async function pullRemoteState(): Promise<StoredState | null> {
  try {
    const response = await request();
    if (!response.ok) return null;
    const data = await response.json();
    if (!data?.ok || !data.payload?.dataByEnterprise) return null;
    return data.payload as StoredState;
  } catch {
    return null;
  }
}

/** 把整份状态镜像到本地 SQLite；失败静默，不影响本地使用 */
export async function pushRemoteState(payload: StoredState): Promise<boolean> {
  try {
    const response = await request({
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    return response.ok;
  } catch {
    return false;
  }
}

export interface BackupInfo {
  name: string;
  bytes: number;
  createdAt: string;
  /** 备份内容摘要：客户数 */
  enterprises?: number;
  /** 备份内容摘要：凭证总数 */
  vouchers?: number;
  /** 文件损坏或无法解析 */
  broken?: boolean;
}

/** 读取服务端的自动备份列表 */
export async function listBackups(): Promise<BackupInfo[]> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT);
    try {
      const response = await fetch('/api/backups', { headers: authHeaders(), signal: controller.signal });
      if (!response.ok) return [];
      const data = await response.json();
      return data?.ok && Array.isArray(data.backups) ? (data.backups as BackupInfo[]) : [];
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

/** 取回某一份备份的完整状态 */
export async function fetchBackup(name: string): Promise<StoredState | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT * 2);
    try {
      const response = await fetch(`/api/backups/${encodeURIComponent(name)}`, {
        headers: authHeaders(),
        signal: controller.signal,
      });
      if (!response.ok) return null;
      const data = await response.json();
      if (!data?.ok || !data.payload?.dataByEnterprise) return null;
      return data.payload as StoredState;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/**
 * 立即生成一份备份（服务端不节流）。
 * 结账、恢复、批量操作等写操作之前调用，出问题可以一键回到操作前。
 */
export async function createBackup(): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT);
    try {
      const response = await fetch('/api/backups', { method: 'POST', headers: authHeaders(), signal: controller.signal });
      if (!response.ok) return null;
      const data = await response.json();
      return data?.name ?? null;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}