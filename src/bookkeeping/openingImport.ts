import type { OpeningRow } from './opening';
import { normalize, numberValue, type Cell } from './invoiceRows';

const CODE_KEYS = ['科目编码', '科目代码', '科目编号', '科目号'];
const NAME_KEYS = ['科目名称', '名称', '科目'];
const DEBIT_KEYS = ['期初借方', '借方余额', '期初余额借方', '借方'];
const CREDIT_KEYS = ['期初贷方', '贷方余额', '期初余额贷方', '贷方'];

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

export interface OpeningImportResult {
  rows: OpeningRow[];
  /** 被跳过的行（没有科目编码） */
  skipped: number;
  /** 借方合计 */
  debit: number;
  /** 贷方合计 */
  credit: number;
}

/**
 * 纯函数：把表格行解析成期初余额。
 * 支持「科目编码 / 科目名称 / 期初借方 / 期初贷方」这类列名，
 * 金额可以是文本、带千分位或货币符号。
 */
export function parseOpeningRows(rawRows: Cell[][]): OpeningImportResult {
  if (!rawRows.length) throw new Error('文件里没有可读取的数据');

  const headerIndex = rawRows.findIndex((row) => {
    const cells = row.map((cell) => normalize(cell));
    return (
      cells.some((cell) => CODE_KEYS.some((key) => cell.includes(normalize(key)))) ||
      (cells.some((cell) => cell.includes('科目')) && cells.some((cell) => cell.includes('借方')))
    );
  });
  if (headerIndex < 0) {
    throw new Error('没有找到表头。请确认文件包含「科目编码 / 期初借方 / 期初贷方」等列。');
  }

  const headers = rawRows[headerIndex].map((cell) => normalize(cell));
  const codeIndex = pickIndex(headers, CODE_KEYS);
  const nameIndex = pickIndex(headers, NAME_KEYS);
  const debitIndex = pickIndex(headers, DEBIT_KEYS);
  const creditIndex = pickIndex(headers, CREDIT_KEYS);

  if (codeIndex < 0) throw new Error('没有找到「科目编码」列');
  if (debitIndex < 0 && creditIndex < 0) throw new Error('没有找到「期初借方 / 期初贷方」列');

  const byCode = new Map<string, OpeningRow>();
  let skipped = 0;

  rawRows.slice(headerIndex + 1).forEach((row) => {
    const code = String(row[codeIndex] ?? '').replace(/\s/g, '');
    if (!code || !/\d/.test(code)) {
      skipped += 1;
      return;
    }
    const name = nameIndex >= 0 ? String(row[nameIndex] ?? '').trim() : '';
    const debit = debitIndex >= 0 ? numberValue(row[debitIndex]) : 0;
    const credit = creditIndex >= 0 ? numberValue(row[creditIndex]) : 0;
    if (!debit && !credit) return;
    byCode.set(code, {
      code,
      name: name || code,
      debit: Math.round(debit * 100) / 100,
      credit: Math.round(credit * 100) / 100,
    });
  });

  const rows = Array.from(byCode.values()).sort((left, right) => left.code.localeCompare(right.code));
  if (!rows.length) throw new Error('表头找到了，但没有读到有效数据行');

  return {
    rows,
    skipped,
    debit: Math.round(rows.reduce((sum, row) => sum + row.debit, 0) * 100) / 100,
    credit: Math.round(rows.reduce((sum, row) => sum + row.credit, 0) * 100) / 100,
  };
}

/** 导入的期初按科目编码覆盖到现有期初上，没出现过的科目保留 */
export function mergeOpeningRows(base: OpeningRow[], incoming: OpeningRow[]): OpeningRow[] {
  const map = new Map(base.map((row) => [row.code, { ...row }]));
  incoming.forEach((row) => {
    map.set(row.code, { ...row });
  });
  return Array.from(map.values()).sort((left, right) => left.code.localeCompare(right.code));
}

export const OPENING_TEMPLATE_HEADERS = ['科目编码', '科目名称', '期初借方', '期初贷方'];
