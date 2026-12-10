import { defaultAccounts } from './accounts';

/** 期初余额表的一行：科目级，借贷分列 */
export interface OpeningRow {
  code: string;
  name: string;
  debit: number;
  credit: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** 建账初始值：按标准科目表生成全 0 的期初，由用户自己填 */
export const defaultOpeningRows = (): OpeningRow[] =>
  defaultAccounts()
    .filter((account) => account.enabled !== false)
    .map((account) => ({
      code: account.code,
      name: account.name,
      debit: 0,
      credit: 0,
    }));

/** 新建客户时用的期初：科目结构同标准科目表，金额清零 */
export const emptyOpeningRows = (): OpeningRow[] => defaultOpeningRows();

export const openingTotals = (rows: OpeningRow[]) => {
  const debit = round2(sum(rows.map((row) => row.debit)));
  const credit = round2(sum(rows.map((row) => row.credit)));
  return {
    debit,
    credit,
    difference: round2(debit - credit),
    balanced: Math.abs(debit - credit) < 0.005,
  };
};

/** 按科目前缀汇总期初余额，供资产负债表取数 */
export const openingByCode = (rows: OpeningRow[], code: string) => {
  const hit = rows.filter((row) => row.code.startsWith(code));
  const debit = sum(hit.map((row) => row.debit));
  const credit = sum(hit.map((row) => row.credit));
  return { debit: round2(debit), credit: round2(credit) };
};

/** 合并：把用户录入的期初覆盖到默认期初上（按科目编码） */
export function mergeOpening(base: OpeningRow[], override: OpeningRow[] | undefined): OpeningRow[] {
  if (!override || !override.length) return base;
  const map = new Map(base.map((row) => [row.code, { ...row }]));
  override.forEach((row) => {
    map.set(row.code, { ...row });
  });
  return Array.from(map.values()).sort((left, right) => left.code.localeCompare(right.code));
}

/**
 * 取某一期间的期初余额：
 * 1. 按期间存过的优先；
 * 2. 已经有多期间数据但这一期没存过 → 空期初（不把样例期初套到新月份）；
 * 3. 完全没有多期间数据 → 兼容旧字段，再退回样例期初。
 */
export function resolveOpening(
  raw: { opening?: OpeningRow[]; openings?: Record<string, OpeningRow[]> },
  key: string
): OpeningRow[] {
  if (raw.openings && raw.openings[key]) return raw.openings[key];
  if (raw.openings && Object.keys(raw.openings).length) return emptyOpeningRows();
  return raw.opening ?? defaultOpeningRows();
}

/**
 * 把「旧版单份期初」迁到按期存储。
 *
 * 早期新建客户时只存了一份 opening，翻月后写入 openings[下月]，
 * 于是 openings 一旦非空，当月就取不到期初了（resolveOpening 会返回空）。
 * 凡是准备写 openings 之前，都先用这个函数把旧字段搬进当期。
 */
export function seedOpeningByPeriod<T extends { opening?: OpeningRow[]; openings?: Record<string, OpeningRow[]> }>(
  raw: T,
  key: string
): T {
  if (raw.openings && Object.keys(raw.openings).length) return raw;
  const legacy = raw.opening;
  if (!legacy || !legacy.length) return raw;
  return { ...raw, openings: { [key]: legacy } };
}

/** 把期末余额转成下期期初（借方余额进借方，贷方余额进贷方） */
export function openingFromEnding(
  rows: { code: string; name: string; endingDebit: number; endingCredit: number }[]
): OpeningRow[] {
  return rows
    .filter((row) => row.endingDebit || row.endingCredit)
    .map((row) => ({
      code: row.code,
      name: row.name,
      debit: round2(row.endingDebit),
      credit: round2(row.endingCredit),
    }));
}
