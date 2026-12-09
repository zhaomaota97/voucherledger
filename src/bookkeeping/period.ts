import type { Invoice, Voucher } from './types';

/** 期间信息：'2026年11月' / '2026-11' 都支持 */
export interface PeriodInfo {
  year: number;
  month: number;
  /** 'YYYY-MM' */
  key: string;
  /** '2026年11月' */
  label: string;
}

const pad = (value: number) => String(value).padStart(2, '0');

export function parsePeriod(input: string): PeriodInfo {
  const text = String(input || '').trim();
  const match =
    text.match(/^(\d{4})\s*[年\-/]\s*(\d{1,2})\s*月?$/) || text.match(/^(\d{4})(\d{2})$/);
  const now = new Date();
  const year = match ? Number(match[1]) : now.getFullYear();
  const month = match ? Math.min(Math.max(Number(match[2]), 1), 12) : now.getMonth() + 1;
  return {
    year,
    month,
    key: `${year}-${pad(month)}`,
    label: `${year}年${month}月`,
  };
}

/** 从凭证/发票日期取期间键：'2026-11-30' → '2026-11' */
export const periodKeyOfDate = (date: string): string =>
  /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : '';

export const inPeriod = (date: string, key: string): boolean => periodKeyOfDate(date) === key;

/** 下一期：2026年11月 → 2026年12月；12 月 → 次年 1 月 */
export function nextPeriod(input: string): PeriodInfo {
  const current = parsePeriod(input);
  const nextMonth = current.month === 12 ? 1 : current.month + 1;
  const nextYear = current.month === 12 ? current.year + 1 : current.year;
  return parsePeriod(`${nextYear}-${nextMonth}`);
}

export const prevPeriod = (input: string): PeriodInfo => {
  const current = parsePeriod(input);
  const prevMonth = current.month === 1 ? 12 : current.month - 1;
  const prevYear = current.month === 1 ? current.year - 1 : current.year;
  return parsePeriod(`${prevYear}-${prevMonth}`);
};

/**
 * 取当前期间的数据切片。
 * 只有「日期落在本期间」的发票与凭证会出现在页面上，历史期间留在原始数据里。
 */
export function slicePeriod<T extends { invoices: Invoice[]; vouchers: Voucher[] }>(
  data: T,
  key: string
): T {
  return {
    ...data,
    invoices: data.invoices.filter((invoice) => inPeriod(invoice.date, key)),
    vouchers: data.vouchers.filter((voucher) => inPeriod(voucher.date, key)),
  };
}

/**
 * 把编辑后的本期切片合并回完整数据：
 * 保留其他期间的数据，只替换本期的发票与凭证。
 */
export function mergePeriod<T extends { invoices: Invoice[]; vouchers: Voucher[] }>(
  raw: T,
  view: T,
  key: string
): T {
  return {
    ...raw,
    ...view,
    invoices: [...raw.invoices.filter((invoice) => !inPeriod(invoice.date, key)), ...view.invoices],
    vouchers: [...raw.vouchers.filter((voucher) => !inPeriod(voucher.date, key)), ...view.vouchers],
  };
}

/** 列出数据里出现过的所有期间，倒序 */
export function listPeriods(vouchers: Voucher[], invoices: Invoice[]): string[] {
  const keys = new Set<string>();
  vouchers.forEach((voucher) => {
    const key = periodKeyOfDate(voucher.date);
    if (key) keys.add(key);
  });
  invoices.forEach((invoice) => {
    const key = periodKeyOfDate(invoice.date);
    if (key) keys.add(key);
  });
  return Array.from(keys).sort().reverse();
}
