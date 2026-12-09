import type { Voucher, VoucherEntry } from './types';

const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/** 结转凭证里的单条分录 */
export interface ClosingLine {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
  summary: string;
}

/** 五步结转中的一步；一步生成一张凭证，可能有多条分录 */
export interface ClosingStep {
  step: number;
  key: string;
  title: string;
  /** 展示用的主方向科目 */
  debitCode: string;
  debitName: string;
  creditCode: string;
  creditName: string;
  /** 展示用的金额（净额） */
  amount: number;
  summary: string;
  lines: ClosingLine[];
}

interface EntryRef {
  accountCode: string;
  accountName: string;
  debit: number;
  credit: number;
}

const VAT_RATE = 0.12;
const INCOME_TAX_RATE = 0.25;

const collectEntries = (vouchers: Voucher[]): EntryRef[] =>
  vouchers
    .filter((voucher) => voucher.source !== 'closing')
    .flatMap((voucher) =>
      voucher.entries.map((entry) => ({
        accountCode: entry.accountCode,
        accountName: entry.accountName,
        debit: entry.debit,
        credit: entry.credit,
      }))
    );

const netOf = (entries: EntryRef[], prefixes: string[], side: 'debit' | 'credit') => {
  const hit = entries.filter((entry) => prefixes.some((prefix) => entry.accountCode.startsWith(prefix)));
  const debit = sum(hit.map((entry) => entry.debit));
  const credit = sum(hit.map((entry) => entry.credit));
  return credit - debit === 0 && side === 'debit' ? 0 : round2(side === 'debit' ? debit - credit : credit - debit);
};

/** 按科目汇聚损益发生额：返回 code → { 名称, 净额 } */
const groupByAccount = (
  entries: EntryRef[],
  match: (code: string) => boolean,
  side: 'debit' | 'credit'
) => {
  const map = new Map<string, { name: string; amount: number }>();
  entries
    .filter((entry) => match(entry.accountCode))
    .forEach((entry) => {
      const current = map.get(entry.accountCode) || { name: entry.accountName, amount: 0 };
      current.amount += side === 'debit' ? entry.debit - entry.credit : entry.credit - entry.debit;
      current.name = current.name || entry.accountName;
      map.set(entry.accountCode, current);
    });
  return Array.from(map.entries())
    .map(([code, value]) => ({ code, name: value.name, amount: round2(value.amount) }))
    .filter((item) => item.amount > 0);
};

const isRevenue = (code: string) => /^(60|61|63)/.test(code);
const isExpense = (code: string) => /^(64|66|67)/.test(code);

/**
 * 依据本期普通凭证测算五步结转。
 * 口径：先转出未交增值税（销项 − 进项），再按应交增值税计提附加税，
 * 然后结转损益（收入与费用分别结平），计提所得税，最后把所得税费用再结转一次。
 */
export function buildClosingPlan(vouchers: Voucher[]): ClosingStep[] {
  const entries = collectEntries(vouchers);

  // 销项与进项分别取，不能再互相抵扣两次
  const outputVat = Math.max(netOf(entries, ['22210105'], 'credit'), 0);
  const inputVat = Math.max(netOf(entries, ['22210101'], 'debit'), 0);
  const payableVat = round2(Math.max(outputVat - inputVat, 0));
  const surcharge = round2(payableVat * VAT_RATE);

  const revenueAccounts = groupByAccount(entries, isRevenue, 'credit');
  const baseExpenseAccounts = groupByAccount(entries, isExpense, 'debit');
  // 第 2 步计提的附加税本身就是本期费用，必须并入结转损益，否则利润总额会少减这一笔
  const expenseAccounts = (() => {
    const list = baseExpenseAccounts.map((item) => ({ ...item }));
    if (surcharge > 0) {
      const hit = list.find((item) => item.code === '6403');
      if (hit) {
        hit.amount = round2(hit.amount + surcharge);
      } else {
        list.push({ code: '6403', name: '税金及附加', amount: surcharge });
      }
    }
    return list;
  })();
  const revenueTotal = round2(sum(revenueAccounts.map((item) => item.amount)));
  const expenseTotal = round2(sum(expenseAccounts.map((item) => item.amount)));
  const profit = round2(revenueTotal - expenseTotal);
  const incomeTax = round2(Math.max(profit, 0) * INCOME_TAX_RATE);

  // 第 3 步：收入与费用分别结平，不能只把收入转过去
  const profitTransferLines: ClosingLine[] = [
    ...revenueAccounts.map((item) => ({
      accountCode: item.code,
      accountName: item.name,
      debit: item.amount,
      credit: 0,
      summary: '结转收入类科目',
    })),
    {
      accountCode: '4103',
      accountName: '本年利润',
      debit: 0,
      credit: revenueTotal,
      summary: '结转本期收入',
    },
    {
      accountCode: '4103',
      accountName: '本年利润',
      debit: expenseTotal,
      credit: 0,
      summary: '结转本期成本费用',
    },
    ...expenseAccounts.map((item) => ({
      accountCode: item.code,
      accountName: item.name,
      debit: 0,
      credit: item.amount,
      summary: '结平成本费用类科目',
    })),
  ];

  return [
    {
      step: 1,
      key: 'vat-transfer',
      title: '转出未交增值税',
      debitCode: '22210106',
      debitName: '应交税费—应交增值税（转出未交增值税）',
      creditCode: '222102',
      creditName: '应交税费—未交增值税',
      amount: payableVat,
      summary: '月末转出本月未交增值税',
      lines: [
        {
          accountCode: '22210106',
          accountName: '应交税费—应交增值税（转出未交增值税）',
          debit: payableVat,
          credit: 0,
          summary: '月末转出本月未交增值税',
        },
        {
          accountCode: '222102',
          accountName: '应交税费—未交增值税',
          debit: 0,
          credit: payableVat,
          summary: '月末转出本月未交增值税',
        },
      ],
    },
    {
      step: 2,
      key: 'surcharge',
      title: '计提附加税',
      debitCode: '6403',
      debitName: '税金及附加',
      creditCode: '222103',
      creditName: '应交税费—城建税及教育费附加',
      amount: surcharge,
      summary: '按本月应交增值税计提附加税',
      lines: [
        {
          accountCode: '6403',
          accountName: '税金及附加',
          debit: surcharge,
          credit: 0,
          summary: '按本月应交增值税计提附加税',
        },
        {
          accountCode: '222103',
          accountName: '应交税费—城建税及教育费附加',
          debit: 0,
          credit: surcharge,
          summary: '按本月应交增值税计提附加税',
        },
      ],
    },
    {
      step: 3,
      key: 'profit-transfer',
      title: '结转损益',
      debitCode: '6001',
      debitName: '主营业务收入等收入类科目',
      creditCode: '4103',
      creditName: '本年利润（成本费用转入借方）',
      amount: profit,
      summary: '结转本期收入与成本费用至本年利润',
      lines: profitTransferLines,
    },
    {
      step: 4,
      key: 'income-tax',
      title: '计提所得税',
      debitCode: '6801',
      debitName: '所得税费用',
      creditCode: '222104',
      creditName: '应交税费—应交企业所得税',
      amount: incomeTax,
      summary: '按利润总额预缴季度企业所得税',
      lines: [
        {
          accountCode: '6801',
          accountName: '所得税费用',
          debit: incomeTax,
          credit: 0,
          summary: '按利润总额预缴季度企业所得税',
        },
        {
          accountCode: '222104',
          accountName: '应交税费—应交企业所得税',
          debit: 0,
          credit: incomeTax,
          summary: '按利润总额预缴季度企业所得税',
        },
      ],
    },
    {
      step: 5,
      key: 'profit-transfer-2',
      title: '再结转损益',
      debitCode: '4103',
      debitName: '本年利润',
      creditCode: '6801',
      creditName: '所得税费用',
      amount: incomeTax,
      summary: '把所得税费用结平至本年利润',
      lines: [
        {
          accountCode: '4103',
          accountName: '本年利润',
          debit: incomeTax,
          credit: 0,
          summary: '把所得税费用结平至本年利润',
        },
        {
          accountCode: '6801',
          accountName: '所得税费用',
          debit: 0,
          credit: incomeTax,
          summary: '把所得税费用结平至本年利润',
        },
      ],
    },
  ];
}

/** 期间是否已结账锁定：只要存在结转凭证就算已结账 */
export const isPeriodLocked = (vouchers: Voucher[]): boolean =>
  vouchers.some((voucher) => voucher.source === 'closing');

/** 反结账：移除结转凭证，把期间解锁 */
export const removeClosingVouchers = (vouchers: Voucher[]): Voucher[] =>
  vouchers.filter((voucher) => voucher.source !== 'closing');

/** 期间末：取该期最后一天 */
export function periodEndOf(vouchers: Voucher[], fallback = '2026-11-30'): string {
  const dates = vouchers
    .map((voucher) => voucher.date)
    .filter((date) => /^\d{4}-\d{2}-\d{2}$/.test(date))
    .sort();
  if (!dates.length) return fallback;
  const latest = dates[dates.length - 1];
  const [year, month] = latest.split('-');
  const lastDay = new Date(Number(year), Number(month), 0).getDate();
  return `${year}-${month}-${String(lastDay).padStart(2, '0')}`;
}

const numberSeq = (vouchers: Voucher[]): number => {
  let max = 0;
  vouchers.forEach((voucher) => {
    const match = voucher.number.match(/(\d+)$/);
    if (match) max = Math.max(max, Number(match[1]));
  });
  return max;
};

const stepBalanced = (lines: ClosingLine[]) => {
  const debit = round2(sum(lines.map((line) => line.debit)));
  const credit = round2(sum(lines.map((line) => line.credit)));
  return Math.abs(debit - credit) < 0.005;
};

/**
 * 生成结转凭证：先剔除旧的结转凭证（幂等重算），再按五步计划逐条生成。
 * 金额为 0 或借贷不平的步骤不生成，避免脏凭证进账。
 */
export function buildClosingVouchers(vouchers: Voucher[], plan: ClosingStep[]): Voucher[] {
  const kept = vouchers.filter((voucher) => voucher.source !== 'closing');
  const date = periodEndOf(kept);
  const monthTag = date.slice(0, 7).replace('-', '');
  let sequence = numberSeq(kept);
  const created: Voucher[] = [];

  plan.forEach((step) => {
    const lines = step.lines
      .map((line) => ({ ...line, debit: round2(line.debit), credit: round2(line.credit) }))
      .filter((line) => line.debit > 0 || line.credit > 0);
    if (!lines.length || !stepBalanced(lines)) return;

    sequence += 1;
    const id = `closing-${monthTag}-${sequence}`;
    const entries: VoucherEntry[] = lines.map((line, index) => ({
      id: `${id}-${index + 1}`,
      summary: line.summary,
      accountCode: line.accountCode,
      accountName: line.accountName,
      debit: line.debit,
      credit: line.credit,
    }));

    created.push({
      id,
      number: `记-${monthTag}-${String(sequence).padStart(3, '0')}`,
      date,
      summary: step.summary,
      status: 'posted',
      source: 'closing',
      templateName: `期末结转—${step.title}`,
      invoiceIds: [],
      entries,
      createdAt: new Date().toISOString(),
    });
  });

  return created;
}
