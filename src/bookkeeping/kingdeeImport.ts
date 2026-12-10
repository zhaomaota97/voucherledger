import type { AccountCategory, AccountDirection, AccountRow } from './accounts';
import type { OpeningRow } from './opening';
import type { Voucher, VoucherEntry } from './types';
import { normalize, numberValue, type Cell } from './invoiceRows';

/**
 * 金蝶账无忧（及同类财务软件）账套导入。
 *
 * 全部是纯函数：输入是 Excel 解析出来的二维单元格数组，输出是本项目的数据结构，
 * 便于在不依赖浏览器的环境里回归测试。
 *
 * 支持的输入：
 * 1. 凭证导出：日期 / 凭证字 / 凭证号 / 分录序号 / 摘要 / 科目代码 / 科目名称 / 借方金额 / 贷方金额
 * 2. 科目表导出：编码 / 名称 / 类别 / 方向（列名有别名，缺列时按编码首位推断）
 * 3. 期初余额导出：科目编码 / 期初借方 / 期初贷方（或期初余额 + 方向）
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

const VOUCHER_KEYS = {
  date: ['日期', '记账日期', '凭证日期'],
  word: ['凭证字', '凭证类别', '字'],
  number: ['凭证号', '凭证号数', '号'],
  lineNo: ['分录序号', '序号', '行号'],
  summary: ['摘要', '分录摘要'],
  code: ['科目代码', '科目编码', '会计科目编码', '科目编号'],
  name: ['科目名称', '会计科目', '科目'],
  debit: ['借方金额', '借方', '借方本币'],
  credit: ['贷方金额', '贷方', '贷方本币'],
};

const ACCOUNT_KEYS = {
  code: ['科目代码', '科目编码', '编码', '科目编号'],
  name: ['科目名称', '名称', '会计科目'],
  category: ['类别', '科目类别', '科目类型'],
  direction: ['方向', '余额方向', '科目方向'],
};

const OPENING_KEYS = {
  code: ['科目代码', '科目编码', '编码'],
  name: ['科目名称', '名称'],
  debit: ['期初借方', '借方余额', '期初余额借方', '年初借方'],
  credit: ['期初贷方', '贷方余额', '期初余额贷方', '年初贷方'],
  balance: ['期初余额', '年初余额'],
  direction: ['方向', '余额方向'],
};

/** 找到表头行：包含关键列的那一行 */
function findHeader(rows: Cell[][], required: string[]): number {
  for (let index = 0; index < Math.min(rows.length, 20); index += 1) {
    const cells = rows[index].map((cell) => normalize(cell));
    const hits = required.filter((key) =>
      cells.some((cell) => cell === normalize(key) || cell.includes(normalize(key)))
    ).length;
    if (hits >= Math.min(2, required.length)) return index;
  }
  return -1;
}

function pickIndex(headers: string[], keys: string[]): number {
  for (const key of keys) {
    const index = headers.findIndex((header) => header === normalize(key));
    if (index >= 0) return index;
  }
  for (const key of keys) {
    const index = headers.findIndex((header) => header.includes(normalize(key)));
    if (index >= 0) return index;
  }
  return -1;
}

/** 一级科目编码首位 → 类别（1 资产 / 2 负债 / 3 权益 / 4 成本 / 5 损益 / 6 损益） */
export function inferCategoryByCode(code: string): {
  category: AccountCategory;
  direction: AccountDirection;
} {
  const head = code.slice(0, 1);
  switch (head) {
    case '1':
      return { category: 'asset', direction: 'debit' };
    case '2':
      return { category: 'liability', direction: 'credit' };
    case '3':
      return { category: 'equity', direction: 'credit' };
    case '4':
      return { category: 'equity', direction: 'credit' };
    case '5':
      // 小企业准则：5001 主营业务收入为贷方，5401 主营业务成本为借方
      return /^(50|51|53)/.test(code)
        ? { category: 'profit', direction: 'credit' }
        : { category: 'profit', direction: 'debit' };
    case '6':
      return /^(60|61|63)/.test(code)
        ? { category: 'profit', direction: 'credit' }
        : { category: 'profit', direction: 'debit' };
    default:
      return { category: 'asset', direction: 'debit' };
  }
}

const LEVEL_LENGTH: Record<number, number> = { 1: 4, 2: 7, 3: 9 };

const levelOf = (code: string): number => {
  if (code.length <= 4) return 1;
  if (code.length <= 7) return 2;
  return 3;
};

const parentOf = (code: string): string => {
  const level = levelOf(code);
  if (level === 1) return '';
  const length = LEVEL_LENGTH[level - 1];
  return code.slice(0, length);
};

// ---------------------------------------------------------------------------
// 凭证
// ---------------------------------------------------------------------------

export interface VoucherImportResult {
  vouchers: Voucher[];
  /** 读取到的分录行数 */
  lines: number;
  /** 被跳过的行（无科目代码等） */
  skipped: number;
  /** 借贷不平衡的凭证号 */
  unbalanced: string[];
  /** 涉及月份 */
  periods: string[];
}

/**
 * 解析财务软件导出的凭证明细（一行一条分录）。
 * 同一「日期 + 凭证字 + 凭证号」的分录合并成一张凭证。
 */
export function parseKingdeeVouchers(rows: Cell[][]): VoucherImportResult {
  if (!rows.length) throw new Error('凭证明细文件是空的');

  const headerIndex = findHeader(rows, [...VOUCHER_KEYS.code, ...VOUCHER_KEYS.number]);
  if (headerIndex < 0) {
    throw new Error('没有找到表头。请确认包含「凭证号 / 科目代码」等列。');
  }

  const headers = rows[headerIndex].map((cell) => normalize(cell));
  const idx = {
    date: pickIndex(headers, VOUCHER_KEYS.date),
    word: pickIndex(headers, VOUCHER_KEYS.word),
    number: pickIndex(headers, VOUCHER_KEYS.number),
    lineNo: pickIndex(headers, VOUCHER_KEYS.lineNo),
    summary: pickIndex(headers, VOUCHER_KEYS.summary),
    code: pickIndex(headers, VOUCHER_KEYS.code),
    name: pickIndex(headers, VOUCHER_KEYS.name),
    debit: pickIndex(headers, VOUCHER_KEYS.debit),
    credit: pickIndex(headers, VOUCHER_KEYS.credit),
  };

  if (idx.code < 0) throw new Error('没有找到「科目代码」列');
  if (idx.debit < 0 && idx.credit < 0) throw new Error('没有找到「借方金额 / 贷方金额」列');

  const groups = new Map<string, { date: string; word: string; number: string; lines: VoucherEntry[] }>();
  let skipped = 0;
  let lineCount = 0;

  const text = (row: Cell[], index: number) => (index >= 0 ? String(row[index] ?? '').trim() : '');

  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    const code = text(row, idx.code).replace(/\s/g, '');
    if (!code || !/\d/.test(code)) {
      skipped += 1;
      continue;
    }
    const name = text(row, idx.name) || code;
    const debit = idx.debit >= 0 ? round2(numberValue(row[idx.debit])) : 0;
    const credit = idx.credit >= 0 ? round2(numberValue(row[idx.credit])) : 0;
    if (!debit && !credit) continue;

    // 日期可能带时分秒，统一截取前 10 位
    const rawDate = text(row, idx.date);
    const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : rawDate;
    const word = text(row, idx.word) || '记';
    const number = text(row, idx.number) || '1';
    const key = `${date}|${word}|${number}`;

    let group = groups.get(key);
    if (!group) {
      group = { date, word, number, lines: [] };
      groups.set(key, group);
    }
    lineCount += 1;
    group.lines.push({
      id: `kd-${key}-${group.lines.length + 1}`,
      summary: text(row, idx.summary),
      accountCode: code,
      accountName: name,
      debit,
      credit,
    });
  }

  if (!groups.size) throw new Error('表头找到了，但没有读到有效的凭证分录');

  const unbalanced: string[] = [];
  const periods = new Set<string>();
  const vouchers: Voucher[] = [];

  Array.from(groups.values())
    .sort((left, right) => `${left.date}${left.number}`.localeCompare(`${right.date}${right.number}`))
    .forEach((group) => {
      const month = group.date.slice(0, 7);
      if (month) periods.add(month);
      const debit = round2(group.lines.reduce((sum, line) => sum + line.debit, 0));
      const credit = round2(group.lines.reduce((sum, line) => sum + line.credit, 0));
      const number = `${group.word}-${month.replace('-', '')}-${String(group.number).padStart(3, '0')}`;
      const summaryText = group.lines[0]?.summary || '';
      // 结转/结平的凭证单独标记，利润表口径据此排除；计提类不算结转
      const isClosing = /结转|结平/.test(summaryText) && !/计提/.test(summaryText);
      if (Math.abs(debit - credit) > 0.005) unbalanced.push(number);

      vouchers.push({
        id: `kd-${month}-${group.number}`,
        number,
        date: group.date,
        summary: summaryText,
        status: 'posted',
        source: isClosing ? 'closing' : 'manual',
        // 模板名写清类型，便于利润表识别口径
        templateName: isClosing ? '结转损益' : '外部账套导入',
        invoiceIds: [],
        entries: group.lines,
        createdAt: new Date().toISOString(),
      });
    });

  return {
    vouchers,
    lines: lineCount,
    skipped,
    unbalanced,
    periods: Array.from(periods).sort(),
  };
}

// ---------------------------------------------------------------------------
// 科目表
// ---------------------------------------------------------------------------

/**
 * 解析科目表导出。缺「类别 / 方向」列时按编码首位推断，
 * 这样只导凭证也能自动生成可用的科目表。
 */
export function parseKingdeeAccounts(rows: Cell[][]): AccountRow[] {
  const headerIndex = findHeader(rows, ACCOUNT_KEYS.code);
  if (headerIndex < 0) throw new Error('科目表里没有找到「科目编码」列');

  const headers = rows[headerIndex].map((cell) => normalize(cell));
  const codeIndex = pickIndex(headers, ACCOUNT_KEYS.code);
  const nameIndex = pickIndex(headers, ACCOUNT_KEYS.name);
  const categoryIndex = pickIndex(headers, ACCOUNT_KEYS.category);
  const directionIndex = pickIndex(headers, ACCOUNT_KEYS.direction);

  const byCode = new Map<string, AccountRow>();
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    const code = String(row[codeIndex] ?? '').replace(/\s/g, '');
    if (!code || !/\d/.test(code)) continue;
    const name = nameIndex >= 0 ? String(row[nameIndex] ?? '').trim() : '';
    const inferred = inferCategoryByCode(code);

    const categoryText = categoryIndex >= 0 ? String(row[categoryIndex] ?? '').trim() : '';
    let category = inferred.category;
    if (/资产/.test(categoryText)) category = 'asset';
    else if (/负债/.test(categoryText)) category = 'liability';
    else if (/权益|所有者/.test(categoryText)) category = 'equity';
    else if (/成本/.test(categoryText)) category = 'cost';
    else if (/损益|收入|费用/.test(categoryText)) category = 'profit';

    const directionText = directionIndex >= 0 ? String(row[directionIndex] ?? '').trim() : '';
    const direction: AccountDirection =
      directionText === '借' ? 'debit' : directionText === '贷' ? 'credit' : inferred.direction;

    byCode.set(code, {
      code,
      name: name || code,
      category,
      direction,
      enabled: true,
      level: levelOf(code),
      parent: parentOf(code),
    });
  }

  if (!byCode.size) throw new Error('科目表里没有读到有效数据');
  return Array.from(byCode.values()).sort((left, right) => left.code.localeCompare(right.code));
}

/** 只从凭证里反推科目表（没有单独导科目表时使用） */
export function deriveAccountsFromVouchers(vouchers: Voucher[]): AccountRow[] {
  const map = new Map<string, AccountRow>();
  vouchers.forEach((voucher) => {
    voucher.entries.forEach((entry) => {
      if (map.has(entry.accountCode)) return;
      const inferred = inferCategoryByCode(entry.accountCode);
      map.set(entry.accountCode, {
        code: entry.accountCode,
        name: entry.accountName || entry.accountCode,
        category: inferred.category,
        direction: inferred.direction,
        enabled: true,
        level: levelOf(entry.accountCode),
        parent: parentOf(entry.accountCode),
      });
    });
  });
  return Array.from(map.values()).sort((left, right) => left.code.localeCompare(right.code));
}

// ---------------------------------------------------------------------------
// 期初余额
// ---------------------------------------------------------------------------

export interface OpeningImportOutcome {
  rows: OpeningRow[];
  debit: number;
  credit: number;
  balanced: boolean;
}

/**
 * 解析期初余额。支持两种列：
 * - 直接给出「期初借方 / 期初贷方」
 * - 只给「期初余额 + 方向」，按方向拆到借贷
 */
export function parseKingdeeOpening(rows: Cell[][]): OpeningImportOutcome {
  const headerIndex = findHeader(rows, OPENING_KEYS.code);
  if (headerIndex < 0) throw new Error('期初余额表里没有找到「科目编码」列');

  const headers = rows[headerIndex].map((cell) => normalize(cell));
  const codeIndex = pickIndex(headers, OPENING_KEYS.code);
  const nameIndex = pickIndex(headers, OPENING_KEYS.name);
  const debitIndex = pickIndex(headers, OPENING_KEYS.debit);
  const creditIndex = pickIndex(headers, OPENING_KEYS.credit);
  const balanceIndex = pickIndex(headers, OPENING_KEYS.balance);
  const directionIndex = pickIndex(headers, OPENING_KEYS.direction);

  if (debitIndex < 0 && creditIndex < 0 && balanceIndex < 0) {
    throw new Error('没有找到「期初借方 / 期初贷方」或「期初余额」列');
  }

  const byCode = new Map<string, OpeningRow>();
  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    const code = String(row[codeIndex] ?? '').replace(/\s/g, '');
    if (!code || !/\d/.test(code)) continue;

    let debit = debitIndex >= 0 ? round2(numberValue(row[debitIndex])) : 0;
    let credit = creditIndex >= 0 ? round2(numberValue(row[creditIndex])) : 0;

    if (!debit && !credit && balanceIndex >= 0) {
      const balance = round2(numberValue(row[balanceIndex]));
      const direction = directionIndex >= 0 ? String(row[directionIndex] ?? '').trim() : '';
      if (direction === '贷') credit = Math.abs(balance);
      else if (direction === '借') debit = Math.abs(balance);
      else if (balance < 0) credit = -balance;
      else debit = balance;
    }

    // 负的借方等价于贷方，反之亦然（财务软件常用负数表示反向余额）
    if (debit < 0) {
      credit = round2(credit - debit);
      debit = 0;
    }
    if (credit < 0) {
      debit = round2(debit - credit);
      credit = 0;
    }
    if (!debit && !credit) continue;

    byCode.set(code, {
      code,
      name: nameIndex >= 0 ? String(row[nameIndex] ?? '').trim() || code : code,
      debit,
      credit,
    });
  }

  const result = Array.from(byCode.values()).sort((left, right) => left.code.localeCompare(right.code));
  const debit = round2(result.reduce((sum, row) => sum + row.debit, 0));
  const credit = round2(result.reduce((sum, row) => sum + row.credit, 0));
  return { rows: result, debit, credit, balanced: Math.abs(debit - credit) < 0.005 };
}

/** 导入计划：先算清楚要建什么，再由界面确认 */
export interface MigrationPlan {
  vouchers: Voucher[];
  accounts: AccountRow[];
  opening: OpeningRow[];
  periods: string[];
  lines: number;
  skipped: number;
  unbalanced: string[];
  openingDebit: number;
  openingCredit: number;
  openingBalanced: boolean;
  /** 是否从凭证反推科目表 */
  accountsDerived: boolean;
  /** 是否导入了期初 */
  hasOpening: boolean;
  issues: string[];
}

export function buildMigrationPlan(input: {
  voucherRows?: Cell[][];
  accountRows?: Cell[][];
  openingRows?: Cell[][];
}): MigrationPlan {  const issues: string[] = [];
  let voucherResult: VoucherImportResult | null = null;
  let accounts: AccountRow[] = [];
  let opening: OpeningRow[] = [];
  let accountsDerived = false;
  let openingDebit = 0;
  let openingCredit = 0;
  let openingBalanced = true;
  let hasOpening = false;

  if (input.voucherRows && input.voucherRows.length) {
    voucherResult = parseKingdeeVouchers(input.voucherRows);
    if (voucherResult.unbalanced.length) {
      issues.push(`${voucherResult.unbalanced.length} 张凭证借贷不平：${voucherResult.unbalanced.slice(0, 5).join('、')}`);
    }
    if (voucherResult.skipped) {
      issues.push(`跳过 ${voucherResult.skipped} 行无科目代码的数据`);
    }
  } else {
    issues.push('没有选择凭证明细文件');
  }

  if (input.accountRows && input.accountRows.length) {
    accounts = parseKingdeeAccounts(input.accountRows);
  } else if (voucherResult) {
    accounts = deriveAccountsFromVouchers(voucherResult.vouchers);
    accountsDerived = true;
  }

  if (input.openingRows && input.openingRows.length) {
    const outcome = parseKingdeeOpening(input.openingRows);
    opening = outcome.rows;
    openingDebit = outcome.debit;
    openingCredit = outcome.credit;
    openingBalanced = outcome.balanced;
    hasOpening = opening.length > 0;
    if (!outcome.balanced) {
      issues.push(`期初借贷不平：借 ${openingDebit} / 贷 ${openingCredit}`);
    }
  } else if (voucherResult) {
    issues.push('没有选择期初余额文件：首个有凭证月份的期初将为 0');
  }

  return {
    vouchers: voucherResult ? voucherResult.vouchers : [],
    accounts,
    opening,
    periods: voucherResult ? voucherResult.periods : [],
    lines: voucherResult ? voucherResult.lines : 0,
    skipped: voucherResult ? voucherResult.skipped : 0,
    unbalanced: voucherResult ? voucherResult.unbalanced : [],
    openingDebit,
    openingCredit,
    openingBalanced,
    accountsDerived,
    hasOpening,
    issues,
  };
}

// ---------------------------------------------------------------------------
// 追加凭证到现有账套（不新建账套）
// ---------------------------------------------------------------------------

export interface VoucherAppendPlan {
  /** 可以新增的凭证（已去重） */
  fresh: Voucher[];
  /** 重复（凭证号已存在）被跳过的张数 */
  duplicates: number;
  /** 涉及期间 */
  periods: string[];
  /** 分录条数 */
  lines: number;
  /** 借贷不平的凭证号 */
  unbalanced: string[];
  /** 凭证用到、但科目表里没有的科目 */
  missingAccounts: AccountRow[];
  /** 没有读到任何有效凭证 */
  empty: boolean;
  issues: string[];
}

/**
 * 把 Excel 里的凭证追加到当前账套。
 *
 * - 用「凭证号」判重，重复的忽略；
 * - 科目表里缺失的科目自动按编码推断类别，交给调用方决定是否补进科目表；
 * - 借贷不平的凭证单独报出来，由界面阻止导入。
 */
export function buildVoucherAppendPlan(
  rows: Cell[][],
  existing: { vouchers: Voucher[]; accounts: AccountRow[] }
): VoucherAppendPlan {
  const parsed = parseKingdeeVouchers(rows);
  const issues: string[] = [];

  const knownNumbers = new Set(existing.vouchers.map((voucher) => voucher.number));
  const fresh: Voucher[] = [];
  let duplicates = 0;

  parsed.vouchers.forEach((voucher) => {
    if (knownNumbers.has(voucher.number)) {
      duplicates += 1;
      return;
    }
    fresh.push(voucher);
  });

  // 已存在的科目编码
  const knownCodes = new Set(existing.accounts.map((account) => account.code));
  const missing = new Map<string, AccountRow>();
  fresh.forEach((voucher) => {
    voucher.entries.forEach((entry) => {
      if (knownCodes.has(entry.accountCode) || missing.has(entry.accountCode)) return;
      const inferred = inferCategoryByCode(entry.accountCode);
      missing.set(entry.accountCode, {
        code: entry.accountCode,
        name: entry.accountName || entry.accountCode,
        category: inferred.category,
        direction: inferred.direction,
        enabled: true,
        level: levelOf(entry.accountCode),
        parent: parentOf(entry.accountCode),
      });
    });
  });

  if (parsed.unbalanced.length) {
    issues.push(`${parsed.unbalanced.length} 张凭证借贷不平：${parsed.unbalanced.slice(0, 5).join('、')}`);
  }
  if (duplicates) {
    issues.push(`${duplicates} 张凭证号已存在，将跳过`);
  }
  if (missing.size) {
    issues.push(`${missing.size} 个科目不在科目表中，导入时会自动补入`);
  }

  const periods = Array.from(new Set(fresh.map((voucher) => voucher.date.slice(0, 7)).filter(Boolean))).sort();

  return {
    fresh,
    duplicates,
    periods,
    lines: fresh.reduce((sum, voucher) => sum + voucher.entries.length, 0),
    unbalanced: parsed.unbalanced,
    missingAccounts: Array.from(missing.values()).sort((left, right) => left.code.localeCompare(right.code)),
    empty: fresh.length === 0,
    issues,
  };
}