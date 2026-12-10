import type { Voucher } from './types';
import { normalize, numberValue, type Cell } from './invoiceRows';

/**
 * 银行对账单导入与对账。
 *
 * 现实中的流水文件有两种常见形态：
 * 1. 带节标记：首行 `[HISTORYDETAIL]`，第二行才是表头（工行/建行导出常见）
 * 2. 直接给表头
 * 这里两种都兼容。
 */

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface BankTxn {
  id: string;
  /** 交易日期 YYYY-MM-DD */
  date: string;
  /** 收 = 钱进来（贷方），付 = 钱出去（借方） */
  direction: 'in' | 'out';
  amount: number;
  counterparty: string;
  summary: string;
  memo: string;
  /** 银行自己给的余额（用于校验） */
  balance?: number;
  /** 已匹配的凭证号 */
  voucherNumber?: string;
  /** 匹配依据：金额 / 对方单位 */
  matchType?: 'amount' | 'counterparty';
}

const HEADER_KEYS = {
  date: ['交易时间', '交易日期', '记账日期', '日期'],
  flag: ['借贷标志', '借贷方向', '收支标志'],
  counterparty: ['对方单位', '对方账户名称', '对方户名', '交易对手'],
  inAmount: ['转入金额', '收入金额', '贷方发生额', '收入'],
  outAmount: ['转出金额', '支出金额', '借方发生额', '支出'],
  amount: ['交易金额', '发生额', '金额'],
  balance: ['余额', '账户余额'],
  summary: ['摘要', '交易摘要'],
  memo: ['附言', '用途', '备注'],
};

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

/** 找到表头行：跳过 `[HISTORYDETAIL]` 之类的节标记 */
function findHeaderRow(rows: Cell[][]): number {
  for (let index = 0; index < Math.min(rows.length, 15); index += 1) {
    const cells = rows[index].map((cell) => normalize(cell));
    const hasDate = cells.some((cell) => HEADER_KEYS.date.some((key) => cell.includes(normalize(key))));
    const hasMoney = cells.some((cell) =>
      [...HEADER_KEYS.inAmount, ...HEADER_KEYS.outAmount, ...HEADER_KEYS.amount].some((key) =>
        cell.includes(normalize(key))
      )
    );
    if (hasDate && hasMoney) return index;
  }
  return -1;
}

/** 解析流水文件为规范化的交易列表 */
export function parseBankStatement(rows: Cell[][]): BankTxn[] {
  if (!rows.length) throw new Error('银行流水文件是空的');
  const headerIndex = findHeaderRow(rows);
  if (headerIndex < 0) {
    throw new Error('没有找到表头。请确认包含「交易时间 / 转入金额 / 转出金额」等列。');
  }

  const headers = rows[headerIndex].map((cell) => normalize(cell));
  const idx = {
    date: pickIndex(headers, HEADER_KEYS.date),
    flag: pickIndex(headers, HEADER_KEYS.flag),
    counterparty: pickIndex(headers, HEADER_KEYS.counterparty),
    inAmount: pickIndex(headers, HEADER_KEYS.inAmount),
    outAmount: pickIndex(headers, HEADER_KEYS.outAmount),
    amount: pickIndex(headers, HEADER_KEYS.amount),
    balance: pickIndex(headers, HEADER_KEYS.balance),
    summary: pickIndex(headers, HEADER_KEYS.summary),
    memo: pickIndex(headers, HEADER_KEYS.memo),
  };

  if (idx.inAmount < 0 && idx.outAmount < 0 && idx.amount < 0) {
    throw new Error('没有找到金额列（转入金额 / 转出金额 / 交易金额）');
  }

  const text = (row: Cell[], index: number) => (index >= 0 ? String(row[index] ?? '').trim() : '');
  const txns: BankTxn[] = [];

  for (let index = headerIndex + 1; index < rows.length; index += 1) {
    const row = rows[index] || [];
    const rawDate = text(row, idx.date);
    if (!rawDate) continue;
    const date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : rawDate;

    const inAmount = idx.inAmount >= 0 ? round2(numberValue(row[idx.inAmount])) : 0;
    const outAmount = idx.outAmount >= 0 ? round2(numberValue(row[idx.outAmount])) : 0;
    let amount = round2(Math.abs(inAmount || outAmount));
    let direction: 'in' | 'out' = inAmount ? 'in' : 'out';

    // 只有单一「金额」列时，用借贷标志或正负号判断方向
    if (!amount && idx.amount >= 0) {
      const raw = round2(numberValue(row[idx.amount]));
      amount = round2(Math.abs(raw));
      const flag = text(row, idx.flag);
      if (/贷|收|入/.test(flag)) direction = 'in';
      else if (/借|付|出/.test(flag)) direction = 'out';
      else direction = raw < 0 ? 'out' : 'in';
    }

    if (!amount) continue;

    txns.push({
      id: `txn-${index}`,
      date,
      direction,
      amount,
      counterparty: text(row, idx.counterparty),
      summary: text(row, idx.summary),
      memo: idx.memo >= 0 ? text(row, idx.memo) : '',
      balance: idx.balance >= 0 ? round2(numberValue(row[idx.balance])) : undefined,
    });
  }

  if (!txns.length) throw new Error('表头找到了，但没有读到有效的流水记录');
  // 银行导出常按日期倒序，统一按日期升序，便于算期末余额与逐日比对
  return txns.sort((left, right) => left.date.localeCompare(right.date));
}

// ---------------------------------------------------------------------------
// 对账匹配
// ---------------------------------------------------------------------------

/** 记账里所有「资金」科目：现金 + 银行存款 + 其他货币资金 */
export const isFundAccount = (code: string) =>
  code.startsWith('1001') || code.startsWith('1002') || code.startsWith('1012');

/** 银行对账只看银行存款与其他货币资金；库存现金属于现金盘点范畴 */
export const isBankAccount = (code: string) =>
  code.startsWith('1002') || code.startsWith('1012');

export interface BankMatchResult {
  /** 已配对的流水（含对应凭证号） */
  matched: BankTxn[];
  /** 找不到凭证的流水：银行有、账上没有 */
  bankOnly: BankTxn[];
  /** 有凭证但银行流水里没有对应记录的凭证号 */
  bookOnly: string[];
  /** 流水期末余额（取最后一条的余额） */
  endingBalance?: number;
  /** 流水期间内收/付合计 */
  totalIn: number;
  totalOut: number;
}

const dayGap = (left: string, right: string) => {
  const a = new Date(`${left}T00:00:00`).getTime();
  const b = new Date(`${right}T00:00:00`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 999;
  return Math.abs(a - b) / 86400000;
};

/**
 * 用「金额 + 方向 + 日期邻近」把流水和凭证配对。
 *
 * 配对规则（够用且可解释）：
 * - 只考虑分录里含资金科目的凭证；
 * - 金额必须与凭证中资金科目的发生额相等（部分匹配不支持，宁可报出来人工处理）；
 * - 日期差 ≤ windowDays（默认 7 天），取差额最小的；
 * - 每条凭证只匹配一条流水。
 */
export function matchBankTransactions(
  txns: BankTxn[],
  vouchers: Voucher[],
  options: { windowDays?: number; bankOnly?: boolean } = {}
): BankMatchResult {
  // 财务软件常把整月凭证日期统一记为月末，所以默认给满一个月的窗口；
  // 金额与方向才是主要判据，日期只用来打破平局。
  const windowDays = options.windowDays ?? 31;
  const fundFilter = options.bankOnly === false ? isFundAccount : isBankAccount;

  // 把每张凭证折算成一条资金流水候选
  const candidates = vouchers
    .map((voucher) => {
      const inflow = round2(
        voucher.entries.filter((e) => fundFilter(e.accountCode)).reduce((sum, e) => sum + e.debit, 0)
      );
      const outflow = round2(
        voucher.entries.filter((e) => fundFilter(e.accountCode)).reduce((sum, e) => sum + e.credit, 0)
      );
      if (!inflow && !outflow) return null;
      const allText = [voucher.summary, ...voucher.entries.map((e) => e.summary)].join(' ');
      return {
        voucher,
        direction: inflow >= outflow ? ('in' as const) : ('out' as const),
        amount: inflow >= outflow ? inflow : outflow,
        text: allText,
      };
    })
    .filter(Boolean) as {
    voucher: Voucher;
    direction: 'in' | 'out';
    amount: number;
    text: string;
  }[];

  const usedVoucher = new Set<string>();
  const matched: BankTxn[] = [];
  const pending: BankTxn[] = [];

  /** 第一轮：金额相等 + 方向一致 + 日期邻近，最可靠 */
  txns.forEach((txn) => {
    const scored = candidates
      .filter(
        (candidate) =>
          !usedVoucher.has(candidate.voucher.id) &&
          candidate.direction === txn.direction &&
          Math.abs(candidate.amount - txn.amount) < 0.005
      )
      .map((candidate) => ({ candidate, gap: dayGap(candidate.voucher.date, txn.date) }))
      .filter((item) => item.gap <= windowDays)
      .sort((left, right) => left.gap - right.gap);

    if (!scored.length) {
      pending.push(txn);
      return;
    }
    const hit = scored[0].candidate;
    usedVoucher.add(hit.voucher.id);
    matched.push({ ...txn, voucherNumber: hit.voucher.number, matchType: 'amount' });
  });

  /**
   * 第二轮：账务里常把多笔流水合并成一张凭证（如"取现/xx2026-10-08;取现/xx2026-10-12"），
   * 金额对不上，但摘要里往往写了对方单位，于是按「对方单位 + 方向 + 日期邻近」再配一次。
   */
  const bankOnly: BankTxn[] = [];
  pending.forEach((txn) => {
    const name = txn.counterparty.replace(/[（(].*?[)）]/g, '').trim();
    if (name.length < 4) {
      bankOnly.push(txn);
      return;
    }
    const scored = candidates
      .filter(
        (candidate) =>
          !usedVoucher.has(candidate.voucher.id) &&
          candidate.direction === txn.direction &&
          candidate.text.includes(name)
      )
      .map((candidate) => ({ candidate, gap: dayGap(candidate.voucher.date, txn.date) }))
      .filter((item) => item.gap <= windowDays)
      .sort((left, right) => left.gap - right.gap || left.candidate.amount - right.candidate.amount);

    if (!scored.length) {
      bankOnly.push(txn);
      return;
    }
    const hit = scored[0].candidate;
    usedVoucher.add(hit.voucher.id);
    matched.push({ ...txn, voucherNumber: hit.voucher.number, matchType: 'counterparty' });
  });

  const bookOnly = candidates
    .filter((candidate) => !usedVoucher.has(candidate.voucher.id))
    .map((candidate) => candidate.voucher.number);

  /**
   * 第三轮：同一笔业务被拆成多条流水、账上却合成一张凭证
   * （典型：一天内多次"待报解预算收入"税款，账上是一张「缴纳税款」凭证）。
   * 按「同日期 + 同方向」把剩余流水组合求和，与未匹配凭证金额比对。
   */
  const grouped = new Map<string, BankTxn[]>();
  bankOnly.forEach((txn) => {
    const key = `${txn.date}|${txn.direction}`;
    grouped.set(key, [...(grouped.get(key) || []), txn]);
  });

  const merged: BankTxn[] = [];
  const stillBankOnly: BankTxn[] = [];
  grouped.forEach((group, key) => {
    const [date, direction] = key.split('|') as [string, 'in' | 'out'];
    const groupTotal = round2(group.reduce((sum, txn) => sum + txn.amount, 0));
    const hit = candidates.find(
      (candidate) =>
        !usedVoucher.has(candidate.voucher.id) &&
        candidate.direction === direction &&
        Math.abs(candidate.amount - groupTotal) < 0.005 &&
        dayGap(candidate.voucher.date, date) <= windowDays
    );
    if (hit && group.length > 1) {
      usedVoucher.add(hit.voucher.id);
      group.forEach((txn) => {
        merged.push({ ...txn, voucherNumber: hit.voucher.number, matchType: 'amount' });
      });
    } else {
      stillBankOnly.push(...group);
    }
  });

  matched.push(...merged);

  const bookOnlyAfter = candidates
    .filter((candidate) => !usedVoucher.has(candidate.voucher.id))
    .map((candidate) => candidate.voucher.number);
  bookOnly.length = 0;
  bookOnly.push(...bookOnlyAfter);

  const withBalance = txns.filter((txn) => typeof txn.balance === 'number');
  // txns 已按日期升序，最后一条即期末
  const endingBalance = withBalance.length ? withBalance[withBalance.length - 1].balance : undefined;

  return {
    matched,
    bankOnly: stillBankOnly,
    bookOnly,
    endingBalance,
    totalIn: round2(txns.filter((t) => t.direction === 'in').reduce((sum, t) => sum + t.amount, 0)),
    totalOut: round2(txns.filter((t) => t.direction === 'out').reduce((sum, t) => sum + t.amount, 0)),
  };
}
