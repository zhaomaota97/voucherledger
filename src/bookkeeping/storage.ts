import type { Enterprise, Invoice, Voucher } from './types';
import type { OpeningRow } from './opening';
import type { AccountRow } from './accounts';
import type { AuditEntry } from './audit';

/** 单个账套的数据集 */
export interface DataSet {
  invoices: Invoice[];
  vouchers: Voucher[];
  /** 兼容旧数据：当前期间的期初余额 */
  opening?: OpeningRow[];
  /** 按期间存储的期初余额，键为 'YYYY-MM' */
  openings?: Record<string, OpeningRow[]>;
  /** 科目表；缺省时使用小企业会计准则标准科目 */
  accounts?: AccountRow[];
  /** 客户看账分享链接（令牌 + 有效期） */
  share?: import('./shareLink').ShareLink;
  /** 票据影像库：尚未挂到凭证的原始票据 */
  pendings?: import('./pendings').PendingDocument[];
}

export interface StoredState {
  version: number;
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  /** 账套清单（含用户新建的客户）；缺省时使用内置样例 */
  enterprises?: Enterprise[];
  /** 操作留痕，最多保留最近若干条 */
  audit?: AuditEntry[];
  savedAt: string;
}

const KEY = 'voucherledger:store:v1';
const VERSION = 1;

const isDataSet = (value: unknown): value is DataSet => {
  if (!value || typeof value !== 'object') return false;
  const data = value as DataSet;
  return Array.isArray(data.invoices) && Array.isArray(data.vouchers);
};

/** 读取本地存档；数据损坏或版本不符时返回 null，让调用方回落到初始数据 */
export function loadState(): StoredState | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as StoredState;
    if (!parsed || parsed.version !== VERSION) return null;
    if (!parsed.dataByEnterprise) return null;
    const valid = Object.entries(parsed.dataByEnterprise).filter(([, data]) => isDataSet(data));
    if (!valid.length) return null;
    return { ...parsed, dataByEnterprise: Object.fromEntries(valid) };
  } catch {
    return null;
  }
}

export type CacheStatus = 'ok' | 'trimmed' | 'metadata-only' | 'failed';

/** 浏览器 localStorage 常见上限约 5MB，留出余量后按 4MB 控制 */
export const CACHE_BUDGET_BYTES = 4 * 1024 * 1024;

/** 估算一份存档的字节数（按 UTF-8 上限，中文按 3 字节计） */
export function estimateStateBytes(state: {
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  enterprises?: Enterprise[];
  audit?: AuditEntry[];
}): number {
  try {
    const text = JSON.stringify({ ...state, version: VERSION, savedAt: 'x' });
    let bytes = 0;
    for (let index = 0; index < text.length; index += 1) {
      const code = text.charCodeAt(index);
      bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : 3;
    }
    return bytes;
  } catch {
    return 0;
  }
}

/**
 * 生成缓存降级方案：完整 → 去掉操作日志 → 只留元信息。
 *
 * 数据量大的代账公司（几十户、几年）会超出浏览器缓存上限。
 * 真正的账套数据以本地数据库为准，浏览器缓存只是加速，
 * 所以写不进去时逐级瘦身，而不是整份写入失败、什么都不留。
 */
export function buildCacheAttempts(state: {
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  enterprises?: Enterprise[];
  audit?: AuditEntry[];
}): Array<{ payload: StoredState; status: CacheStatus }> {
  const base: StoredState = { ...state, version: VERSION, savedAt: new Date().toISOString() };
  return [
    { payload: base, status: 'ok' },
    { payload: { ...base, audit: [] }, status: 'trimmed' },
    { payload: { ...base, audit: [], dataByEnterprise: {} }, status: 'metadata-only' },
  ];
}

/** 存档到 localStorage：写不下时逐级降级，返回实际使用的级别 */
export function saveState(state: {
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  enterprises?: Enterprise[];
  audit?: AuditEntry[];
}): CacheStatus {
  const attempts = buildCacheAttempts(state);
  for (const attempt of attempts) {
    try {
      localStorage.setItem(KEY, JSON.stringify(attempt.payload));
      return attempt.status;
    } catch (error) {
      console.warn('浏览器缓存写入失败，尝试降级', attempt.status, error);
    }
  }
  return 'failed';
}

export function clearState(): void {
  try {
    localStorage.removeItem(KEY);
  } catch (error) {
    console.warn('清除本地存档失败', error);
  }
}

/** 导出成可下载的 JSON 文本 */
export function exportStateText(state: {
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  enterprises?: Enterprise[];
  audit?: AuditEntry[];
}): string {
  return JSON.stringify(
    { ...state, version: VERSION, exportedAt: new Date().toISOString() },
    null,
    2
  );
}

/** 从 JSON 文本恢复；格式不对直接抛错，由调用方提示 */
export function importStateText(text: string): StoredState {
  const parsed = JSON.parse(text) as StoredState;
  if (!parsed || !parsed.dataByEnterprise) {
    throw new Error('文件格式不对：缺少 dataByEnterprise');
  }
  const entries = Object.entries(parsed.dataByEnterprise);
  if (!entries.length || !entries.every(([, data]) => isDataSet(data))) {
    throw new Error('文件格式不对：账套数据不完整');
  }
  return {
    version: VERSION,
    scope: parsed.scope === 'global' ? 'global' : 'enterprise',
    enterpriseId: parsed.enterpriseId || Object.keys(parsed.dataByEnterprise)[0],
    dataByEnterprise: parsed.dataByEnterprise,
    enterprises: Array.isArray(parsed.enterprises) ? parsed.enterprises : undefined,
    audit: Array.isArray(parsed.audit) ? parsed.audit : undefined,
    savedAt: parsed.savedAt || new Date().toISOString(),
  };
}

/** 本地存档的统计信息，给设置页展示 */
export function stateSummary(state: StoredState | null) {
  if (!state) return { saved: false, enterprises: 0, invoices: 0, vouchers: 0, savedAt: '' };
  const datasets = Object.values(state.dataByEnterprise);
  return {
    saved: true,
    enterprises: datasets.length,
    invoices: datasets.reduce((sum, data) => sum + data.invoices.length, 0),
    vouchers: datasets.reduce((sum, data) => sum + data.vouchers.length, 0),
    savedAt: state.savedAt,
  };
}
