import { reportData } from './mockData';

/** 期初余额表的一行：科目级，借贷分列 */
export interface OpeningRow {
  code: string;
  name: string;
  debit: number;
  credit: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** 建账初始值：沿用样例数据的期初余额 */
export const defaultOpeningRows = (): OpeningRow[] =>
  reportData.trialBalance.map((item) => ({
    code: item.code,
    name: item.name,
    debit: item.openingDebit,
    credit: item.openingCredit,
  }));

/** 新建客户时用的期初：科目结构照搬样例，金额清零，等用户填 */
export const emptyOpeningRows = (): OpeningRow[] =>
  defaultOpeningRows().map((row) => ({ ...row, debit: 0, credit: 0 }));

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
