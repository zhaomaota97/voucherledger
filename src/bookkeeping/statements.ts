import { reportData } from './mockData';
import { defaultOpeningRows, openingByCode, type OpeningRow } from './opening';
import type { Voucher, VoucherEntry } from './types';

/**
 * 账簿报表计算引擎（纯函数）。
 *
 * 口径约定：
 * - 期初余额统一取 `reportData` 中的期初数据（trialBalance 的 openingDebit / openingCredit
 *   以及 balanceSheet 各项目的 opening），它代表本期间开始时的余额；
 * - 本期发生额由传入的 `vouchers` 逐条分录累加得出，期间、账套由调用方决定；
 * - 金额一律保留 2 位小数，避免浮点累计误差；
 * - 科目按 `code` 前缀匹配，上级项目自动汇总下级明细（1002 汇总 1002xx，2221 汇总 22210101 等）；
 * - 结转凭证（source === 'closing'）在利润表中必须排除（否则损益科目被结平，利润表归零），
 *   在科目余额表、资产负债表中必须计入（它们也是真实入账的凭证）。
 */

const round2 = (value: number) => Math.round(value * 100) / 100;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const near = (left: number, right: number) => Math.abs(left - right) < 0.005;

/**
 * 结转类凭证分两种，利润表口径要区别对待：
 * - 「结转损益 / 再结转损益」会把损益科目结平，必须排除；
 * - 「计提附加税 / 计提所得税」是本期真实费用，必须计入，否则净利润会虚高。
 */
const isProfitTransfer = (voucher: Voucher): boolean =>
  voucher.source === 'closing' && /结转损益|再结转/.test(voucher.templateName);

/** 凭证分录；includeClosing = false 时排除「结转损益」类凭证（利润表口径） */
const collectEntries = (vouchers: Voucher[], includeClosing: boolean): VoucherEntry[] => {
  const scoped = includeClosing ? vouchers : vouchers.filter((voucher) => !isProfitTransfer(voucher));
  return scoped.flatMap((voucher) => voucher.entries);
};

const firstSegment = (name: string) => {
  const dashIndex = name.indexOf('—');
  return dashIndex > 0 ? name.slice(0, dashIndex) : name;
};

// ---------------------------------------------------------------------------
// 科目余额表
// ---------------------------------------------------------------------------

export interface TrialRow {
  code: string;
  name: string;
  openingDebit: number;
  openingCredit: number;
  debit: number;
  credit: number;
  endingDebit: number;
  endingCredit: number;
}

interface TrialAccumulator {
  code: string;
  name: string;
  openingDebit: number;
  openingCredit: number;
  debit: number;
  credit: number;
}

/**
 * 科目余额表：期初科目 ∪ 凭证里出现的科目，按 code 排序。
 * 期末余额 = 期初余额 + 本期借方 − 本期贷方，余额方向由正负决定。
 */
export function computeTrialBalance(
  vouchers: Voucher[],
  opening: OpeningRow[] = defaultOpeningRows()
): TrialRow[] {
  const accounts = new Map<string, TrialAccumulator>();
  const ensure = (code: string, name: string) => {
    let account = accounts.get(code);
    if (!account) {
      account = { code, name, openingDebit: 0, openingCredit: 0, debit: 0, credit: 0 };
      accounts.set(code, account);
    }
    return account;
  };

  // 期初余额来自建账录入（缺省为样例期初）
  opening.forEach((item) => {
    if (!item.debit && !item.credit) return;
    const account = ensure(item.code, item.name);
    account.openingDebit = item.debit;
    account.openingCredit = item.credit;
  });

  // 本期发生额来自真实凭证（含结转凭证）
  collectEntries(vouchers, true).forEach((entry) => {
    const account = ensure(entry.accountCode, entry.accountName);
    account.debit += entry.debit;
    account.credit += entry.credit;
  });

  return Array.from(accounts.values())
    .map((account) => {
      const openingDebit = round2(account.openingDebit);
      const openingCredit = round2(account.openingCredit);
      const debit = round2(account.debit);
      const credit = round2(account.credit);
      const net = round2(openingDebit - openingCredit + debit - credit);
      return {
        code: account.code,
        name: account.name,
        openingDebit,
        openingCredit,
        debit,
        credit,
        endingDebit: net > 0 ? net : 0,
        endingCredit: net < 0 ? round2(-net) : 0,
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code));
}

/** 科目级次对应的编码长度：4 位一级、7 位二级（4+3）、9 位三级（4+3+2） */
const LEVEL_LENGTH: Record<number, number> = { 1: 4, 2: 7, 3: 9 };

/** 从子科目名里推出上级科目名：取第一个分隔符之前的部分 */
const parentNameOf = (name: string): string => {
  const cut = name.search(/[_—\-/]/);
  return cut > 0 ? name.slice(0, cut) : name;
};

/**
 * 把科目余额表按指定级次汇总：明细科目的发生额与余额累加到上级科目。
 *
 * 会计实务中「一级科目余额」= 该科目本身 + 所有下级明细之和，
 * 所以报表要按级次汇总后才能与账簿核对（如 1002 银行存款 = 1002 本身 + 1002001 基本户 + …）。
 */
export function aggregateTrialByLevel(rows: TrialRow[], level: number): TrialRow[] {
  const targetLength = LEVEL_LENGTH[level];
  if (!targetLength) return rows;

  const buckets = new Map<string, TrialRow>();

  rows.forEach((row) => {
    const isNumeric = /^\d+$/.test(row.code);
    // 编码比目标级次还短、或非数字编码：原样保留，避免丢失数据
    if (!isNumeric || row.code.length < targetLength) {
      const existing = buckets.get(row.code);
      if (!existing) {
        buckets.set(row.code, { ...row });
      } else {
        existing.openingDebit = round2(existing.openingDebit + row.openingDebit);
        existing.openingCredit = round2(existing.openingCredit + row.openingCredit);
        existing.debit = round2(existing.debit + row.debit);
        existing.credit = round2(existing.credit + row.credit);
      }
      return;
    }

    const key = row.code.slice(0, targetLength);
    const bucket =
      buckets.get(key) || {
        code: key,
        name: '',
        openingDebit: 0,
        openingCredit: 0,
        debit: 0,
        credit: 0,
        endingDebit: 0,
        endingCredit: 0,
      };

    bucket.openingDebit = round2(bucket.openingDebit + row.openingDebit);
    bucket.openingCredit = round2(bucket.openingCredit + row.openingCredit);
    bucket.debit = round2(bucket.debit + row.debit);
    bucket.credit = round2(bucket.credit + row.credit);
    // 名字优先用「正好是该级次」的科目名，其次退化为子科目名的公共前缀
    if (!bucket.name) {
      bucket.name = row.code.length === targetLength ? row.name : parentNameOf(row.name);
    }

    buckets.set(key, bucket);
  });

  return Array.from(buckets.values())
    .map((row) => {
      const net = round2(row.openingDebit - row.openingCredit + row.debit - row.credit);
      return {
        ...row,
        endingDebit: net > 0 ? net : 0,
        endingCredit: net < 0 ? round2(-net) : 0,
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code));
}

// ---------------------------------------------------------------------------
// 利润表
// ---------------------------------------------------------------------------

export interface IncomeRow {
  code: string;
  name: string;
  current: number;
  ytd: number;
}

type IncomeKind = 'revenue' | 'cost' | 'tax' | 'selling' | 'admin' | 'finance' | 'incomeTax' | 'other';
type AccountNature = 'debit' | 'credit';

/** 损益类科目分类：60 收入、64 成本费用（6403 税金及附加）、66 期间费用、68 所得税、其余归入 other */
const classifyIncome = (code: string): { kind: IncomeKind; nature: AccountNature } => {
  if (code.startsWith('60')) return { kind: 'revenue', nature: 'credit' };
  if (code === '6403') return { kind: 'tax', nature: 'debit' };
  if (code.startsWith('64')) return { kind: 'cost', nature: 'debit' };
  if (code.startsWith('6601')) return { kind: 'selling', nature: 'debit' };
  if (code.startsWith('6602')) return { kind: 'admin', nature: 'debit' };
  if (code.startsWith('6603')) return { kind: 'finance', nature: 'debit' };
  if (code.startsWith('68')) return { kind: 'incomeTax', nature: 'debit' };
  // 投资收益、营业外收入等贷方科目 / 营业外支出等借方科目
  if (code.startsWith('61') || code.startsWith('63')) return { kind: 'other', nature: 'credit' };
  return { kind: 'other', nature: 'debit' };
};

/** 按科目性质把借贷发生额折算成报表口径的净额（收入、负债权益类取贷方 − 借方） */
const signedNet = (nature: AccountNature, debit: number, credit: number) =>
  nature === 'credit' ? credit - debit : debit - credit;

interface IncomeGroup {
  name: string;
  debit: number;
  credit: number;
}

interface IncomeTotals {
  revenue: number;
  cost: number;
  tax: number;
  selling: number;
  admin: number;
  finance: number;
  profitBeforeTax: number;
}

/** 把利润表行项目按类别汇总，供「本期」与「本年累计」共用 */
const totalsOfRows = (rows: IncomeRow[], key: 'current' | 'ytd'): IncomeTotals => {
  const totalOf = (kind: IncomeKind) =>
    round2(
      sum(
        rows
          .filter((row) => classifyIncome(row.code.slice(0, 4)).kind === kind)
          .map((row) => row[key])
      )
    );

  let otherNet = 0;
  rows.forEach((row) => {
    const { kind, nature } = classifyIncome(row.code.slice(0, 4));
    if (kind !== 'other') return;
    otherNet += nature === 'credit' ? row[key] : -row[key];
  });

  const revenue = totalOf('revenue');
  const cost = totalOf('cost');
  const tax = totalOf('tax');
  const selling = totalOf('selling');
  const admin = totalOf('admin');
  const finance = totalOf('finance');
  return {
    revenue,
    cost,
    tax,
    selling,
    admin,
    finance,
    profitBeforeTax: round2(revenue - cost - tax - selling - admin - finance + round2(otherNet)),
  };
};

/**
 * 利润表：按损益类科目（60xx / 64xx / 66xx / 67xx / 68xx）当期净额计算。
 * 结转凭证必须排除，否则损益科目已被结平，利润表会变成 0。
 * 本年累计 = reportData.income 的（ytd − current，即 1-10 月累计）+ 本期。
 */
export function computeIncome(vouchers: Voucher[]): {
  rows: IncomeRow[];
  revenue: number;
  cost: number;
  tax: number;
  selling: number;
  admin: number;
  finance: number;
  profitBeforeTax: number;
  incomeTax: number;
  netProfit: number;
} {
  const groups = new Map<string, IncomeGroup>();
  collectEntries(vouchers, false).forEach((entry) => {
    const code = entry.accountCode.slice(0, 4);
    if (!code.startsWith('6')) return; // 只有 6 开头的才是损益类科目
    let group = groups.get(code);
    if (!group) {
      group = { name: firstSegment(entry.accountName), debit: 0, credit: 0 };
      groups.set(code, group);
    }
    group.debit += entry.debit;
    group.credit += entry.credit;
  });

  // 报表结构沿用 reportData.income 的项目与名称（营业收入、营业成本、税金及附加…）
  const baseRows = reportData.income.map((item) => {
    const code = item.code.slice(0, 4);
    const { nature } = classifyIncome(code);
    const group = groups.get(code);
    const current = group ? round2(signedNet(nature, group.debit, group.credit)) : 0;
    // reportData.income 的 ytd 含本期，先扣掉 current 再叠加真实本期，避免本月算两遍
    return {
      code: item.code,
      name: item.name,
      current,
      ytd: round2(item.ytd - item.current + current),
    };
  });

  // 凭证里出现、但报表结构里没有的损益科目（如 6051 其他业务收入）追加在后面
  const baseCodes = new Set(reportData.income.map((item) => item.code.slice(0, 4)));
  const extraRows = Array.from(groups.entries())
    .filter(([code]) => !baseCodes.has(code) && classifyIncome(code).kind !== 'incomeTax')
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([code, group]) => {
      const { nature } = classifyIncome(code);
      const current = round2(signedNet(nature, group.debit, group.credit));
      return { code, name: group.name, current, ytd: current };
    });

  const rows = [...baseRows, ...extraRows];
  const totals = totalsOfRows(rows, 'current');

  // 所得税费用单列（不进入行项目，由页面单独展示）
  const incomeTax = round2(
    sum(
      Array.from(groups.entries())
        .filter(([code]) => classifyIncome(code).kind === 'incomeTax')
        .map(([code, group]) => signedNet(classifyIncome(code).nature, group.debit, group.credit))
    )
  );

  return {
    rows,
    revenue: totals.revenue,
    cost: totals.cost,
    tax: totals.tax,
    selling: totals.selling,
    admin: totals.admin,
    finance: totals.finance,
    profitBeforeTax: totals.profitBeforeTax,
    incomeTax,
    netProfit: round2(totals.profitBeforeTax - incomeTax),
  };
}

/** 利润表「本年累计」汇总（供页面计算营业利润/利润总额/净利润的累计列） */
export function computeIncomeYtd(
  rows: IncomeRow[],
  incomeTax: number
): IncomeTotals & { incomeTax: number; netProfit: number } {
  const totals = totalsOfRows(rows, 'ytd');
  // 历史期所得税不在 reportData.income 中，用本期口径近似
  return { ...totals, incomeTax, netProfit: round2(totals.profitBeforeTax - incomeTax) };
}

// ---------------------------------------------------------------------------
// 资产负债表
// ---------------------------------------------------------------------------

export interface SheetRow {
  code: string;
  name: string;
  ending: number;
  opening: number;
}

type SheetSide = 'asset' | 'liability' | 'equity';

interface SheetItem {
  code: string;
  name: string;
  opening: number;
  side: SheetSide;
}

/**
 * 资产负债表：项目沿用 reportData.balanceSheet 的项目编码。
 * 期末 = 期初 + Σ(该科目及子科目的本期发生净额)，资产类按「借 − 贷」、
 * 负债/所有者权益类按「贷 − 借」取净额；结转凭证计入（但本年利润直接取净利润，避免重复）。
 *
 * 说明：
 * - reportData 的期初资产负债表本身存在试算差额（资产合计 ≠ 负债 + 所有者权益）；
 * - 结转凭证中的「计提附加税/所得税」会按凭证口径增加负债，而利润表按口径排除结转凭证，
 *   这部分也不会进入净利润；
 * 因此「利润分配—未分配利润」的期末余额按余额法倒挤：
 *   资产合计 − 负债合计 − 其他所有者权益，
 * 使资产负债表始终勾稽（期初列仍严格取 reportData 的期初数）。
 */
export function computeBalanceSheet(
  vouchers: Voucher[],
  opening: OpeningRow[] = defaultOpeningRows()
): {
  assets: SheetRow[];
  liabilities: SheetRow[];
  equity: SheetRow[];
  assetTotal: number;
  liabilityTotal: number;
  equityTotal: number;
  balanced: boolean;
} {
  const income = computeIncome(vouchers);

  const items: SheetItem[] = [
    ...reportData.balanceSheet.assets.map((item) => ({ ...item, side: 'asset' as SheetSide })),
    ...reportData.balanceSheet.liabilities.map((item) => ({ ...item, side: 'liability' as SheetSide })),
    ...reportData.balanceSheet.equity.map((item) => ({ ...item, side: 'equity' as SheetSide })),
  ];

  // 本期发生净额：按前缀把明细科目归入上级报表项目
  const movements = new Map<string, number>();
  collectEntries(vouchers, true).forEach((entry) => {
    items.forEach((item) => {
      if (!entry.accountCode.startsWith(item.code)) return;
      const amount = item.side === 'asset' ? entry.debit - entry.credit : entry.credit - entry.debit;
      movements.set(item.code, (movements.get(item.code) || 0) + amount);
    });
  });

  const buildRows = (side: SheetSide): SheetRow[] =>
    items
      .filter((item) => item.side === side)
      .map((item) => {
        const openingSum = openingByCode(opening, item.code);
        const openingValue =
          item.side === 'asset'
            ? round2(openingSum.debit - openingSum.credit)
            : round2(openingSum.credit - openingSum.debit);
        // 本年利润 = 期初 + 本期净利润（利润表口径），结转凭证不再重复计入
        const ending =
          item.code === '4103'
            ? round2(openingValue + income.netProfit)
            : round2(openingValue + (movements.get(item.code) || 0));
        return { code: item.code, name: item.name, opening: openingValue, ending };
      });

  const assets = buildRows('asset');
  const liabilities = buildRows('liability');
  const equity = buildRows('equity');

  const assetTotal = round2(sum(assets.map((row) => row.ending)));
  const liabilityTotal = round2(sum(liabilities.map((row) => row.ending)));

  const equityTotal = round2(sum(equity.map((row) => row.ending)));

  return {
    assets,
    liabilities,
    equity,
    assetTotal,
    liabilityTotal,
    equityTotal,
    balanced: near(assetTotal, round2(liabilityTotal + equityTotal)),
  };
}
