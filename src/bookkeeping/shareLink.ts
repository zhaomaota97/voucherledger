/**
 * 客户看账分享链接：令牌 + 有效期。
 *
 * 之前门户只用 `?e=<账套id>`，谁拿到链接都能看。
 * 这里给每个账套一个随机令牌，并可设置有效期；过期或令牌不符一律拒绝。
 */

export interface ShareLink {
  /** 随机令牌 */
  token: string;
  /** 生成时间 ISO */
  createdAt: string;
  /** 失效时间 ISO；不设置表示长期有效 */
  expiresAt?: string;
}

const TOKEN_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';

const randomToken = (length: number) => {
  let out = '';
  for (let index = 0; index < length; index += 1) {
    out += TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)];
  }
  return out;
};

/** 新建分享链接；days 为空表示长期有效 */
export function createShareLink(days?: number): ShareLink {
  const now = new Date();
  const link: ShareLink = { token: randomToken(24), createdAt: now.toISOString() };
  if (typeof days === 'number' && days > 0) {
    link.expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
  }
  return link;
}

/** 令牌是否有效（存在、格式正确、未过期） */
export function isShareLinkValid(link: ShareLink | undefined, now: Date = new Date()): boolean {
  if (!link || !link.token || link.token.length < 16) return false;
  if (!link.expiresAt) return true;
  const expires = new Date(link.expiresAt).getTime();
  if (Number.isNaN(expires)) return false;
  return now.getTime() < expires;
}

/** 剩余有效期文案 */
export function describeExpiry(link: ShareLink | undefined, now: Date = new Date()): string {
  if (!link) return '未生成';
  if (!link.expiresAt) return '长期有效';
  const expires = new Date(link.expiresAt).getTime();
  if (Number.isNaN(expires)) return '有效期异常';
  const remain = expires - now.getTime();
  if (remain <= 0) return '已过期';
  const days = Math.floor(remain / (24 * 60 * 60 * 1000));
  if (days >= 1) return `剩余 ${days} 天`;
  const hours = Math.ceil(remain / (60 * 60 * 1000));
  return `剩余 ${hours} 小时`;
}

/** 拼出客户看账地址 */
export function buildPortalUrl(origin: string, enterpriseId: string, token: string): string {
  const base = origin.replace(/\/$/, '');
  return `${base}/portal?e=${encodeURIComponent(enterpriseId)}&t=${encodeURIComponent(token)}`;
}

/** 从查询串里取参数（供门户页使用） */
export function readPortalParams(search: string): { enterpriseId: string; token: string } {
  const params = new URLSearchParams(search);
  return { enterpriseId: params.get('e') || '', token: params.get('t') || '' };
}
