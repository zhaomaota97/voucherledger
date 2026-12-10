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

/** 存档到 localStorage（自动保存，失败不阻塞业务） */
export function saveState(state: {
  scope: 'enterprise' | 'global';
  enterpriseId: string;
  dataByEnterprise: Record<string, DataSet>;
  enterprises?: Enterprise[];
  audit?: AuditEntry[];
}): void {
  try {
    const payload: StoredState = {
      ...state,
      version: VERSION,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(KEY, JSON.stringify(payload));
  } catch (error) {
    console.warn('本地存档失败', error);
  }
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
