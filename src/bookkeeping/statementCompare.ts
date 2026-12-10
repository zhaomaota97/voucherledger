import type { TrialRow } from './statements';
import { normalize, numberValue, type Cell } from './invoiceRows';

/**
 * 对账报告：把外部系统导出的报表与系统自己算的结果逐项比对。
 *
 * 典型用法：客户从别的财务软件迁过来，导一份「科目余额表」，
 * 系统按同一期间重算一遍，把差异列出来——迁移到底对不对，一眼可见。
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

const KEYS = {
  code: ['科目编码', '科目代码', '科目编号', '编码', '代码'],
  name: ['科目名称', '名称', '科目'],
  openingDebit: ['期初借方', '期初余额借方', '年初借方'],
  openingCredit: ['期初贷方', '期初余额贷方', '年初贷方'],
  debit: ['本期借方', '本期发生额借方', '借方发生额', '借方'],
  credit: ['本期贷方', '本期发生额贷方', '贷方发生额', '贷方'],
  endingDebit: ['期末借方', '期末余额借方'],
  endingCredit: ['期末贷方', '期末余额贷方'],
};

export interface ExternalTrialRow {
  code: string;
  name: string;
  openingDebit: number;
  openingCredit: number;
  debit: number;
  credit: number;
  endingDebit: number;
  endingCredit: number;
}

function findHeaderRow(rows: Cell[][]): number {
  for (let index = 0; index < Math.min(rows.length, 20); index += 1) {
    const cells = rows[index].map((cell) => normalize(cell));
    const hasCode = cells.some((cell) => KEYS.code.some((key) => cell.includes(normalize(key))));
    const hasAmount = cells.some((cell) =>
      [...KEYS.debit, ...KEYS.credit, ...KEYS.endingDebit].some((key) => cell.includes(normalize(key)))
    );
    if (hasCode && hasAmount) return index;
  }
  return -1;
}

const pickIndex = (headers: string[], keys: string[]) => {
  for (const key of keys) {
    const index = headers.findIndex((header) => header === normalize(key));
    if (index >= 0) return index;
  }
  for (const key of keys) {
    const index = headers.findIndex((header) => header.includes(normalize(key)));
    if (index >= 0) return index;
  }
  return -1;
};

/** 解析外部系统的科目余额表 */
export function parseExternalTrialBalance(rows: Cell[][]): ExternalTrialRow[] {
  if (!rows.length) throw new Error('报表文件是空的');
  const headerIndex = findHeaderRow(rows);
  if (headerIndex < 0) {
    throw new Error('没有找到表头。请确认包含「科目编码 / 本期借方 / 本期贷方」等列。');
  }

  const headers = rows[headerIndex].map((cell) => normalize(cell));
  const idx = {
    code: pickIndex(headers, KEYS.code),
    name: pickIndex(headers, KEYS.name),
    openingDebit: pickIndex(headers, KEYS.openingDebit),
    openingCredit: pickIndex(headers, KEYS.openingCredit),
    debit: pickIndex(headers, KEYS.debit),
    credit: pickIndex(headers, KEYS.credit),
    endingDebit: pickIndex(headers, KEYS.endingDebit),
    endingCredit: pickIndex(headers, KEYS.endingCredit),
  };
  if (idx.code < 0) throw new Error('没有找到「科目编码」列');

  const byCode = new Map<string, ExternalTrialRow>();
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    const code = String(row[idx.code] ?? '').replace(/\s/g, '');
    if (!code || !/^\d+$/.test(code)) continue;
    if (byCode.has(code)) continue;
    const at = (key: keyof typeof idx) => (idx[key] >= 0 ? round2(numberValue(row[idx[key]])) : 0);
    byCode.set(code, {
      code,
      name: idx.name >= 0 ? String(row[idx.name] ?? '').trim() : '',
      openingDebit: at('openingDebit'),
      openingCredit: at('openingCredit'),
      debit: at('debit'),
      credit: at('credit'),
      endingDebit: at('endingDebit'),
      endingCredit: at('endingCredit'),
    });
  }

  if (!byCode.size) throw new Error('表头找到了，但没有读到有效的科目数据');
  return Array.from(byCode.values()).sort((left, right) => left.code.localeCompare(right.code));
}

export type CompareStatus = 'match' | 'diff' | 'onlyMine' | 'onlyTheirs';

export interface CompareRow {
  code: string;
  name: string;
  status: CompareStatus;
  /** 我方本期借方 / 贷方 / 期末净额 */
  mineDebit: number;
  mineCredit: number;
  mineEnding: number;
  /** 对方 */
  theirDebit: number;
  theirCredit: number;
  theirEnding: number;
  /** 差异（我方 − 对方） */
  debitDiff: number;
  creditDiff: number;
  endingDiff: number;
}

export interface CompareSummary {
  rows: CompareRow[];
  matched: number;
  diffs: number;
  onlyMine: number;
  onlyTheirs: number;
  /** 是否全部一致 */
  consistent: boolean;
}

/**
 * 逐科目比对：我方余额表（一级科目汇总）与外部报表。
 * 期末按净额比较（借 − 贷），避免借贷列示口径差异造成假差异。
 */
export function compareTrialBalance(mine: TrialRow[], theirs: ExternalTrialRow[]): CompareSummary {
  const mineMap = new Map(mine.map((row) => [row.code, row]));
  const theirMap = new Map(theirs.map((row) => [row.code, row]));
  const codes = Array.from(new Set([...Array.from(mineMap.keys()), ...Array.from(theirMap.keys())])).sort();

  const rows: CompareRow[] = codes.map((code) => {
    const a = mineMap.get(code);
    const b = theirMap.get(code);
    const mineDebit = a ? round2(a.debit) : 0;
    const mineCredit = a ? round2(a.credit) : 0;
    const mineEnding = a ? round2(a.endingDebit - a.endingCredit) : 0;
    const theirDebit = b ? round2(b.debit) : 0;
    const theirCredit = b ? round2(b.credit) : 0;
    const theirEnding = b ? round2(b.endingDebit - b.endingCredit) : 0;

    const debitDiff = round2(mineDebit - theirDebit);
    const creditDiff = round2(mineCredit - theirCredit);
    const endingDiff = round2(mineEnding - theirEnding);

    let status: CompareStatus = 'match';
    const allZero = (values: number[]) => values.every((value) => Math.abs(value) < 0.005);
    const mineValues = [mineDebit, mineCredit, mineEnding];
    const theirValues = [theirDebit, theirCredit, theirEnding];

    if (!a && b) {
      // 对方列了但金额全为 0：我方不显示零余额科目，属于列示差异而非真差异
      status = allZero(theirValues) ? 'match' : 'onlyTheirs';
    } else if (a && !b) {
      status = allZero(mineValues) ? 'match' : 'onlyMine';
    } else if (
      Math.abs(debitDiff) > 0.005 ||
      Math.abs(creditDiff) > 0.005 ||
      Math.abs(endingDiff) > 0.005
    ) {
      status = 'diff';
    }

    return {
      code,
      name: (b && b.name) || (a && a.name) || code,
      status,
      mineDebit,
      mineCredit,
      mineEnding,
      theirDebit,
      theirCredit,
      theirEnding,
      debitDiff,
      creditDiff,
      endingDiff,
    };
  });

  const count = (status: CompareStatus) => rows.filter((row) => row.status === status).length;
  return {
    rows,
    matched: count('match'),
    diffs: count('diff'),
    onlyMine: count('onlyMine'),
    onlyTheirs: count('onlyTheirs'),
    consistent: count('diff') === 0 && count('onlyMine') === 0 && count('onlyTheirs') === 0,
  };
}
