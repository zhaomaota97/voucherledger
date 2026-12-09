/** 操作留痕：记录对人影响大的动作，供事后追溯 */

export interface AuditEntry {
  id: string;
  /** ISO 时间 */
  at: string;
  /** 动作名，如「执行结账」「导入发票」 */
  action: string;
  /** 细节，如「生成 5 张结转凭证」 */
  detail?: string;
  enterpriseId?: string;
  enterpriseName?: string;
}

/** 最多保留多少条，避免把存档撑大 */
export const AUDIT_LIMIT = 500;

export function makeAuditEntry(
  action: string,
  detail?: string,
  target?: { id?: string; name?: string }
): AuditEntry {
  return {
    id: `a-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
    at: new Date().toISOString(),
    action,
    detail,
    enterpriseId: target?.id,
    enterpriseName: target?.name,
  };
}

export const appendAudit = (current: AuditEntry[], entry: AuditEntry): AuditEntry[] =>
  [entry, ...current].slice(0, AUDIT_LIMIT);
