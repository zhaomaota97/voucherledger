import type { StoredState } from './storage';

const ENDPOINT = '/api/state';
const TIMEOUT = 3000;

const request = async (init?: RequestInit): Promise<Response> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT);
  try {
    return await fetch(ENDPOINT, { ...init, signal: controller.signal });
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
