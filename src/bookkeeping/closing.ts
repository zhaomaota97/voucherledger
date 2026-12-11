import type { Voucher, VoucherEntry } from './types';
import type { AccountRow } from './accounts';
import type { OpeningRow } from './opening';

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

// 金蝶结转参数（70-smallTax.json / 70-accrueVch.json 逆向）：
//   城建税 7% + 教育费附加 3% + 地方教育附加 2% = 12%，小微六税两费减免 50% → 实际 6%
//   所得税税率 25%，小型微利减免 {k1:5,k2:5,k3:25} → 应纳税所得额 300 万以内实际 5%
const SURCHARGE_RATE = 0.12;
const SURCHARGE_REDUCE = 0.5;
const INCOME_TAX_RATE = 0.25;
const SMALL_PROFIT_INCOME_TAX_RATE = 0.05;
const SMALL_PROFIT_LIMIT = 3000000;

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
  match: (row: { code: string; name: string }) => boolean,
  side: 'debit' | 'credit'
) => {
  const map = new Map<string, { name: string; amount: number }>();
  entries
    .filter((entry) => match({ code: entry.accountCode, name: entry.accountName }))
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


/**
 * 结转要用到的「角色科目」：不同账套的科目编码体系不同（6xxx / 5xxx），
 * 所以先按名称在科目表里找，找不到再退回标准编码。
 */
interface ClosingRoles {
  /** 收入类 / 成本费用类判定 */
  isRevenue: (row: { code: string; name: string }) => boolean;
  isExpense: (row: { code: string; name: string }) => boolean;
  profitThisYear: { code: string; name: string };
  profitDistribution: { code: string; name: string };
  incomeTax: { code: string; name: string };
  surchargeTax: { code: string; name: string };
  vatOutput: { code: string; name: string };
  vatInput: { code: string; name: string };
  vatTransferOut: { code: string; name: string };
  vatUnpaid: { code: string; name: string };
  localTax: { code: string; name: string };
}

const pickBy = (
  accounts: AccountRow[] | undefined,
  pattern: RegExp,
  fallback: { code: string; name: string },
  category?: 'asset' | 'liability' | 'equity' | 'cost' | 'profit',
  deny?: RegExp
): { code: string; name: string } => {
  if (!accounts || !accounts.length) return fallback;
  const hit = accounts.find(
    (account) =>
      pattern.test(account.name) &&
      (!category || account.category === category) &&
      (!deny || !deny.test(account.name))
  );
  return hit ? { code: hit.code, name: hit.name } : fallback;
};

const resolveClosingRoles = (accounts?: AccountRow[]): ClosingRoles => {
  const byCategory = (category: string, direction: string) => (row: { code: string }) => {
    if (!accounts || !accounts.length) return false;
    const found = accounts.find((account) => account.code === row.code);
    return Boolean(found) && found.category === category && found.direction === direction;
  };

  return {
    isRevenue: accounts && accounts.length
      ? byCategory('profit', 'credit')
      : (row) => /^(60|61|63)/.test(row.code),
    isExpense: accounts && accounts.length
      ? byCategory('profit', 'debit')
      : (row) => /^(64|66|67)/.test(row.code),
    profitThisYear: pickBy(accounts, /本年利润/, { code: '4103', name: '本年利润' }, 'equity'),
    // 年结时本年利润结转到利润分配（优先取未分配利润明细）
    profitDistribution:
      pickBy(accounts, /未分配利润/, { code: '4104', name: '利润分配—未分配利润' }, 'equity') ||
      pickBy(accounts, /利润分配/, { code: '4104', name: '利润分配—未分配利润' }, 'equity'),
    incomeTax: pickBy(accounts, /所得税/, { code: '6801', name: '所得税费用' }, 'profit'),
    surchargeTax: pickBy(accounts, /税金及附加/, { code: '6403', name: '税金及附加' }, 'profit'),
    vatOutput: pickBy(accounts, /销项税额/, { code: '22210105', name: '应交税费—应交增值税（销项税额）' }, 'liability'),
    vatInput: pickBy(accounts, /进项税额/, { code: '22210101', name: '应交税费—应交增值税（进项税额）' }, 'liability'),
    vatTransferOut: pickBy(accounts, /转出未交增值税/, {
      code: '22210106',
      name: '应交税费—应交增值税（转出未交增值税）',
    }),
    // 注意排除「转出未交增值税」，否则会把自己当成未交增值税
    vatUnpaid: pickBy(
      accounts,
      /未交增值税/,
      { code: '222102', name: '应交税费—未交增值税' },
      'liability',
      /转出/
    ),
    localTax: pickBy(accounts, /城建税|教育费附加|地方教育/, { code: '222103', name: '应交税费—城建税及教育费附加' }, 'liability'),
  };
};

const isRevenue = (code: string) => /^(60|61|63)/.test(code);
const isExpense = (code: string) => /^(64|66|67)/.test(code);

/**
 * 依据本期普通凭证测算五步结转。
 * 口径：先转出未交增值税（销项 − 进项），再按应交增值税计提附加税，
 * 然后结转损益（收入与费用分别结平），计提所得税，最后把所得税费用再结转一次。
 */
export function buildClosingPlan(
  vouchers: Voucher[],
  accounts?: AccountRow[],
  options: { opening?: import('./opening').OpeningRow[]; periodKey?: string } = {}
): ClosingStep[] {
  const entries = collectEntries(vouchers);
  const roles = resolveClosingRoles(accounts);

  // 销项与进项分别取，不能再互相抵扣两次
  const outputVat = Math.max(netOf(entries, [roles.vatOutput.code], 'credit'), 0);
  const inputVat = Math.max(netOf(entries, [roles.vatInput.code], 'debit'), 0);
  const payableVat = round2(Math.max(outputVat - inputVat, 0));
  const surcharge = round2(payableVat * SURCHARGE_RATE * (1 - SURCHARGE_REDUCE));

  const revenueAccounts = groupByAccount(entries, (row) => roles.isRevenue(row), 'credit');
  const baseExpenseAccounts = groupByAccount(entries, (row) => roles.isExpense(row), 'debit');
  // 第 2 步计提的附加税本身就是本期费用，必须并入结转损益，否则利润总额会少减这一笔
  const expenseAccounts = (() => {
    const list = baseExpenseAccounts.map((item) => ({ ...item }));
    if (surcharge > 0) {
      const hit = list.find((item) => item.code === roles.surchargeTax.code);
      if (hit) {
        hit.amount = round2(hit.amount + surcharge);
      } else {
        list.push({ code: roles.surchargeTax.code, name: roles.surchargeTax.name, amount: surcharge });
      }
    }
    return list;
  })();
  const revenueTotal = round2(sum(revenueAccounts.map((item) => item.amount)));
  const expenseTotal = round2(sum(expenseAccounts.map((item) => item.amount)));
  const profit = round2(revenueTotal - expenseTotal);
  const taxableProfit = Math.max(profit, 0);
  // 小型微利：应纳税所得额 300 万以内按 5% 实际税负（金蝶 incomeTaxRateReduce）
  const incomeTaxRate = taxableProfit > 0 && taxableProfit <= SMALL_PROFIT_LIMIT
    ? SMALL_PROFIT_INCOME_TAX_RATE
    : INCOME_TAX_RATE;
  const incomeTax = round2(taxableProfit * incomeTaxRate);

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
      accountCode: roles.profitThisYear.code,
      accountName: roles.profitThisYear.name,
      debit: 0,
      credit: revenueTotal,
      summary: '结转本期收入',
    },
    {
      accountCode: roles.profitThisYear.code,
      accountName: roles.profitThisYear.name,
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

  const steps: ClosingStep[] = [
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
      debitCode: revenueAccounts[0]?.code || '6001',
      debitName: revenueAccounts.length
        ? `${revenueAccounts[0].name}等收入类科目`
        : '主营业务收入等收入类科目',
      creditCode: roles.profitThisYear.code,
      creditName: `${roles.profitThisYear.name}（成本费用转入借方）`,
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
      debitCode: roles.profitThisYear.code,
      debitName: roles.profitThisYear.name,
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

  // 统一把标准编码改写为当前账套的角色科目（支持 5xxx 等非标准编码体系）
  const codeToRole = new Map<string, { code: string; name: string }>([
    ['4103', roles.profitThisYear],
    ['22210106', roles.vatTransferOut],
    ['222102', roles.vatUnpaid],
    ['6403', roles.surchargeTax],
    ['222103', roles.localTax],
    ['6801', roles.incomeTax],
    ['222104', pickBy(accounts, /应交所得税/, { code: '222104', name: '应交税费—应交企业所得税' })],
  ]);

  const remap = (code: string, name: string) => {
    const role = codeToRole.get(code);
    return role && role.code !== code ? role : { code, name };
  };

  const mapped = steps.map((step) => ({
    ...step,
    ...(() => {
      const debit = remap(step.debitCode, step.debitName);
      const credit = remap(step.creditCode, step.creditName);
      return { debitCode: debit.code, debitName: debit.name, creditCode: credit.code, creditName: credit.name };
    })(),
    lines: step.lines.map((line) => {
      const target = remap(line.accountCode, line.accountName);
      return { ...line, accountCode: target.code, accountName: target.name };
    }),
  }));

  /**
   * 12 月年结：把「本年利润」全年余额转入「利润分配—未分配利润」。
   * 余额 = 期初本年利润 + 本期凭证上的变动 + 本次结转计划对该科目的影响。
   */
  if (options.periodKey && options.periodKey.endsWith('-12')) {
    const profitRole = roles.profitThisYear;
    const distributionRole = roles.profitDistribution;

    const openingRow = (options.opening || []).find((row) => row.code === profitRole.code);
    let net = openingRow ? round2(openingRow.debit - openingRow.credit) : 0;
    entries.forEach((entry) => {
      if (entry.accountCode === profitRole.code) net += entry.debit - entry.credit;
    });
    mapped.forEach((step) => {
      step.lines.forEach((line) => {
        if (line.accountCode === profitRole.code) net += line.debit - line.credit;
      });
    });
    net = round2(net);

    if (Math.abs(net) > 0.005) {
      const amount = Math.abs(net);
      // net < 0 表示贷方余额（盈利）：借本年利润 / 贷利润分配；反之亏损反向
      const lines =
        net < 0
          ? [
              { accountCode: profitRole.code, accountName: profitRole.name, debit: amount, credit: 0, summary: '年结：结转本年利润' },
              { accountCode: distributionRole.code, accountName: distributionRole.name, debit: 0, credit: amount, summary: '年结：转入未分配利润' },
            ]
          : [
              { accountCode: distributionRole.code, accountName: distributionRole.name, debit: amount, credit: 0, summary: '年结：亏损转入未分配利润' },
              { accountCode: profitRole.code, accountName: profitRole.name, debit: 0, credit: amount, summary: '年结：结转本年亏损' },
            ];

      mapped.push({
        step: mapped.length + 1,
        key: 'year-end',
        title: '年结—结转本年利润',
        debitCode: lines[0].accountCode,
        debitName: lines[0].accountName,
        creditCode: lines[1].accountCode,
        creditName: lines[1].accountName,
        amount,
        summary: '年度终了，将本年利润结转至利润分配—未分配利润',
        lines,
      });
    }
  }

  return mapped;
}

/**
 * 结转的统一入口：单户结账与批量结账都必须走这里。
 *
 * 之前批量结账漏传期初与期间，导致 12 月不会生成年结凭证，
 * 与单独结账的结果不一致——这类「两条路径各写一遍」的问题要收敛成一处。
 */
export function buildPeriodClosing(
  vouchers: Voucher[],
  options: { accounts?: AccountRow[]; opening?: OpeningRow[]; periodKey?: string } = {}
): Voucher[] {
  const plan = buildClosingPlan(vouchers, options.accounts, {
    opening: options.opening,
    periodKey: options.periodKey,
  });
  return buildClosingVouchers(vouchers, plan);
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
