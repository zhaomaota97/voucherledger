import type { DataSet } from './storage';
import type { Enterprise } from './types';
import { parsePeriod } from './period';

/**
 * 客户看账门户的期间选择。
 *
 * 客户常会问「上个月的能不能看」，所以门户要能翻往月，
 * 但只能看「有数据且不晚于会计当前期间」的月份——不能看到草稿或未来月份。
 */

/** 该账套可对外展示的期间（降序：最近的在前） */
export function listPortalPeriods(enterprise: Enterprise, raw: DataSet | undefined): string[] {
  if (!raw) return [parsePeriod(enterprise.period).key];
  const currentKey = parsePeriod(enterprise.period).key;

  const keys = new Set<string>();
  (raw.vouchers ?? []).forEach((voucher) => {
    const key = voucher.date.slice(0, 7);
    if (key) keys.add(key);
  });
  Object.keys(raw.openings ?? {}).forEach((key) => {
    if (key) keys.add(key);
  });
  keys.add(currentKey);

  return Array.from(keys)
    .filter((key) => /^\d{4}-\d{2}$/.test(key) && key <= currentKey)
    .sort((left, right) => right.localeCompare(left));
}

/**
 * 解析门户要展示的期间。
 * 传入的期间不可用（未来、无数据、格式错）时回落到会计当前期间。
 */
export function resolvePortalPeriod(
  available: string[],
  currentKey: string,
  requested?: string
): { periodKey: string; fallback: boolean } {
  if (requested && /^\d{4}-\d{2}$/.test(requested) && available.includes(requested)) {
    return { periodKey: requested, fallback: false };
  }
  return { periodKey: available[0] || currentKey, fallback: Boolean(requested) };
}

/** 期间键转中文标签：2026-03 → 2026年3月 */
export function periodLabelOf(key: string): string {
  const [year, month] = key.split('-');
  return `${year}年${Number(month)}月`;
}
