import { defaultOpeningRows, openingByCode, type OpeningRow } from './opening';
import type { Voucher, VoucherEntry } from './types';
import { defaultAccounts, type AccountCategory, type AccountDirection, type AccountRow } from './accounts';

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
 *
 * 外部账套导入的凭证往往没有规范的模板名，所以同时看模板名和摘要。
 */
const isProfitTransfer = (voucher: Voucher): boolean => {
  if (voucher.source !== 'closing') return false;
  const text = `${voucher.templateName} ${voucher.summary}`;
  // 「计提附加税 / 计提所得税」是本期真实费用，不能按结转损益排除
  if (/计提/.test(text)) return false;
  // 摘要可能写成「结转本期损益」「结转损益」「再结转损益」，统一按「结转 / 结平」判断
  return /结转|结平/.test(text);
};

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
 * 利润表：按科目类别（profit）+ 科目名称归类计算。
 * 结转类「结转损益」凭证必须排除，否则损益科目已被结平，利润表会变成 0。
 *
 * 兼容两套科目编码：6xxx（企业会计准则）与 5xxx（小企业会计准则）。
 */
export function computeIncome(
  vouchers: Voucher[],
  accounts: AccountRow[] = defaultAccounts(),
  ytdVouchers?: Voucher[]
) {
  return computeIncomeByAccounts(vouchers, accounts, ytdVouchers);
}

/**
 * @deprecated 累计汇总请直接用 computeIncomeByAccounts 返回的 `ytd`。
 * 这个函数按科目编码前缀分类，对 5xxx 体系不适用，仅为兼容旧调用保留。
 */
export function computeIncomeYtd(
  rows: IncomeRow[],
  incomeTax: number
): IncomeTotals & { incomeTax: number; netProfit: number } {
  const totals = totalsOfRows(rows, 'ytd');
  return { ...totals, incomeTax, netProfit: round2(totals.profitBeforeTax - incomeTax) };
}

/**
 * 资产负债表：按科目类别（asset / liability / equity）汇总一级科目余额。
 * 未结转损益的月份会真实呈现为不平衡——这与财务软件自身的提示一致，
 * 不使用「利润分配倒挤」来掩盖差异。
 */
export function computeBalanceSheet(
  vouchers: Voucher[],
  opening: OpeningRow[] = defaultOpeningRows(),
  accounts: AccountRow[] = defaultAccounts()
) {
  return computeBalanceSheetByAccounts(vouchers, opening, accounts);
}

// ---------------------------------------------------------------------------
// 科目类别驱动的报表（不依赖固定科目编码，兼容 5xxx 与 6xxx 两套体系）
// ---------------------------------------------------------------------------

/** 资产负债表的一行：报表项目级 */
export interface SheetRow {
  code: string;
  name: string;
  ending: number;
  opening: number;
}

/** 科目编码 → 类别/方向 */
const buildAccountIndex = (accounts: AccountRow[]) => {
  const map = new Map<string, { category: AccountCategory; direction: AccountDirection; name: string }>();
  accounts.forEach((account) => {
    map.set(account.code, {
      category: account.category,
      direction: account.direction,
      name: account.name,
    });
  });
  return map;
};

/** 取某个编码的类别：先精确匹配，再退化为最长前缀匹配 */
const lookupAccount = (
  index: Map<string, { category: AccountCategory; direction: AccountDirection; name: string }>,
  code: string
) => {
  const direct = index.get(code);
  if (direct) return direct;
  for (let length = code.length - 1; length >= 4; length -= 1) {
    const parent = index.get(code.slice(0, length));
    if (parent) return parent;
  }
  return null;
};

/**
 * 科目类别驱动的利润表。
 *
 * 不依赖固定科目编码：只要科目表把损益类标成 profit，就能按名称归类到
 * 营业收入 / 营业成本 / 税金及附加 / 销售费用 / 管理费用 / 财务费用 / 所得税。
 * 这样 6xxx（新准则）与 5xxx（小企业准则）两套编码都能出表。
 */
export function computeIncomeByAccounts(
  vouchers: Voucher[],
  accounts: AccountRow[],
  /** 本年累计口径的凭证（1 月至本期）；不传则累计列等同本期 */
  ytdVouchers?: Voucher[]
): {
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
  otherNet: number;
  otherIncome: number;
  otherExpense: number;
  /** 本年累计汇总 */
  ytd: {
    revenue: number;
    cost: number;
    tax: number;
    selling: number;
    admin: number;
    finance: number;
    profitBeforeTax: number;
    incomeTax: number;
    netProfit: number;
    otherNet: number;
    otherIncome: number;
    otherExpense: number;
  };
} {
  const index = buildAccountIndex(accounts);

  const collect = (list: Voucher[]) => {
    const map = new Map<string, IncomeGroup>();
    collectEntries(list, false).forEach((entry) => {
      const info = lookupAccount(index, entry.accountCode);
      if (!info || info.category !== 'profit') return;
      const code = entry.accountCode.slice(0, 4);
      let group = map.get(code);
      if (!group) {
        group = { name: info.name || firstSegment(entry.accountName), debit: 0, credit: 0 };
        map.set(code, group);
      }
      group.debit += entry.debit;
      group.credit += entry.credit;
    });
    return map;
  };

  const groups = collect(vouchers);
  // 本年累计：传了年度凭证就单独聚合，否则与本期相同
  const ytdGroups = ytdVouchers ? collect(ytdVouchers) : null;

  /** 按科目名称归类，兼容 5xxx / 6xxx 两套编码 */
  const kindOfName = (name: string, direction: AccountDirection): IncomeKind => {
    if (/所得税/.test(name)) return 'incomeTax';
    if (/税金及附加|营业税金/.test(name)) return 'tax';
    if (/销售费用|经营费用/.test(name)) return 'selling';
    if (/管理费用/.test(name)) return 'admin';
    if (/财务费用/.test(name)) return 'finance';
    // 营业外收支、投资收益、政府补助等在利润表里单独列示，不能并入营业收入
    if (/营业外|投资收益|补贴|政府补助|公允价值变动/.test(name)) return 'other';
    if (/收入/.test(name) && direction === 'credit') return 'revenue';
    if (/成本/.test(name)) return 'cost';
    return 'other';
  };

  const rows: IncomeRow[] = [];
  let revenue = 0;
  let cost = 0;
  let tax = 0;
  let selling = 0;
  let admin = 0;
  let finance = 0;
  let otherNet = 0;
  let otherIncome = 0;
  let otherExpense = 0;
  let incomeTax = 0;
  // 本年累计的同类汇总（口径与本期一致，供利润表累计列直接使用）
  let ytdRevenue = 0;
  let ytdCost = 0;
  let ytdTax = 0;
  let ytdSelling = 0;
  let ytdAdmin = 0;
  let ytdFinance = 0;
  let ytdIncomeTax = 0;
  let ytdOtherNet = 0;
  let ytdOtherIncome = 0;
  let ytdOtherExpense = 0;

  // 本期或本年累计任一侧有发生额都要出行，否则「本月为 0 但累计有数」的科目会整行消失
  const codes = Array.from(
    new Set([
      ...Array.from(groups.keys()),
      ...(ytdGroups ? Array.from(ytdGroups.keys()) : []),
    ])
  ).sort();

  codes
    .forEach((code) => {
      const group = groups.get(code);
      const ytdGroup = ytdGroups ? ytdGroups.get(code) : undefined;
      const sample = group || ytdGroup;
      if (!sample) return;

      const info = lookupAccount(index, code);
      const direction = info ? info.direction : 'debit';
      const name = info && info.name ? info.name : sample.name;
      const net = group
        ? round2(direction === 'credit' ? group.credit - group.debit : group.debit - group.credit)
        : 0;
      const kind = kindOfName(name, direction);

      const ytdNet = ytdGroup
        ? round2(direction === 'credit' ? ytdGroup.credit - ytdGroup.debit : ytdGroup.debit - ytdGroup.credit)
        : net;
      rows.push({ code, name, current: net, ytd: ytdNet });

      const signedOther = (value: number) => (direction === 'credit' ? value : -value);
      switch (kind) {
        case 'revenue':
          revenue = round2(revenue + net);
          ytdRevenue = round2(ytdRevenue + ytdNet);
          break;
        case 'cost':
          cost = round2(cost + net);
          ytdCost = round2(ytdCost + ytdNet);
          break;
        case 'tax':
          tax = round2(tax + net);
          ytdTax = round2(ytdTax + ytdNet);
          break;
        case 'selling':
          selling = round2(selling + net);
          ytdSelling = round2(ytdSelling + ytdNet);
          break;
        case 'admin':
          admin = round2(admin + net);
          ytdAdmin = round2(ytdAdmin + ytdNet);
          break;
        case 'finance':
          finance = round2(finance + net);
          ytdFinance = round2(ytdFinance + ytdNet);
          break;
        case 'incomeTax':
          incomeTax = round2(incomeTax + net);
          ytdIncomeTax = round2(ytdIncomeTax + ytdNet);
          break;
        default: {
          otherNet = round2(otherNet + signedOther(net));
          ytdOtherNet = round2(ytdOtherNet + signedOther(ytdNet));
          // 营业外收入/支出按总额分列（金蝶利润表行 22 / 24），投资收益等进 otherNet
          if (/营业外收入|政府补助|补贴/.test(name)) {
            otherIncome = round2(otherIncome + Math.abs(signedOther(net)));
            ytdOtherIncome = round2(ytdOtherIncome + Math.abs(signedOther(ytdNet)));
          } else if (/营业外支出/.test(name)) {
            otherExpense = round2(otherExpense + Math.abs(signedOther(net)));
            ytdOtherExpense = round2(ytdOtherExpense + Math.abs(signedOther(ytdNet)));
          }
        }
      }
    });

  const profitBeforeTax = round2(revenue - cost - tax - selling - admin - finance + otherNet);
  const ytdProfitBeforeTax = round2(
    ytdRevenue - ytdCost - ytdTax - ytdSelling - ytdAdmin - ytdFinance + ytdOtherNet
  );
  return {
    rows,
    revenue,
    cost,
    tax,
    selling,
    admin,
    finance,
    profitBeforeTax,
    incomeTax,
    netProfit: round2(profitBeforeTax - incomeTax),
    otherNet,
    otherIncome,
    otherExpense,
    /** 本年累计口径的汇总；未传累计凭证时与本期相同 */
    ytd: {
      revenue: ytdRevenue,
      cost: ytdCost,
      tax: ytdTax,
      selling: ytdSelling,
      admin: ytdAdmin,
      finance: ytdFinance,
      profitBeforeTax: ytdProfitBeforeTax,
      incomeTax: ytdIncomeTax,
      netProfit: round2(ytdProfitBeforeTax - ytdIncomeTax),
      otherNet: ytdOtherNet,
      otherIncome: ytdOtherIncome,
      otherExpense: ytdOtherExpense,
    },
  };
}

/**
 * 科目类别驱动的资产负债表。
 *
 * 直接按科目表里的 asset / liability / equity 分类汇总一级科目余额，
 * 不再依赖固定的报表项目编码；损益通过「结转损益」进入本年利润，
 * 因此未结转的月份会真实呈现为不平衡（与金蝶的提示一致）。
 */
export function computeBalanceSheetByAccounts(
  vouchers: Voucher[],
  opening: OpeningRow[],
  accounts: AccountRow[]
): {
  assets: SheetRow[];
  liabilities: SheetRow[];
  equity: SheetRow[];
  assetTotal: number;
  liabilityTotal: number;
  equityTotal: number;
  balanced: boolean;
  unbalancedBy: number;
} {
  const index = buildAccountIndex(accounts);
  const trial = aggregateTrialByLevel(computeTrialBalance(vouchers, opening), 1);

  // 期初数同样按一级科目汇总，供报表「期初余额」列展示
  const openingByLevel = new Map<string, number>();
  opening.forEach((row) => {
    const key = /^\d+$/.test(row.code) && row.code.length >= 4 ? row.code.slice(0, 4) : row.code;
    openingByLevel.set(key, round2((openingByLevel.get(key) || 0) + row.debit - row.credit));
  });

  const pick = (category: AccountCategory): SheetRow[] =>
    trial
      .filter((row) => {
        const info = lookupAccount(index, row.code);
        return info && info.category === category;
      })
      .map((row) => {
        const info = lookupAccount(index, row.code);
        // 资产按「借 − 贷」，负债/权益按「贷 − 借」
        const ending =
          category === 'asset'
            ? round2(row.endingDebit - row.endingCredit)
            : round2(row.endingCredit - row.endingDebit);
        const openingNet = openingByLevel.get(row.code) || 0;
        const openingValue = category === 'asset' ? round2(openingNet) : round2(-openingNet);
        return {
          code: row.code,
          name: info && info.name ? info.name : row.name,
          ending,
          opening: openingValue,
        };
      })
      .filter((row) => row.ending !== 0 || row.opening !== 0);

  const assets = pick('asset');
  const liabilities = pick('liability');
  const equity = pick('equity');

  // 损益类科目（5xxx/6xxx）期末未结转到本年利润，资产负债表必须把它并入权益，
  // 否则「资产 = 负债 + 所有者权益」会差出当期利润（账无忧这里就是漏了）。
  const profitRows = trial.filter((row) => {
    const info = lookupAccount(index, row.code);
    return info && info.category === 'profit';
  });
  const profitEnding = round2(
    sum(profitRows.map((row) => round2(row.endingCredit - row.endingDebit)))
  );
  const profitOpening = round2(
    opening
      .filter((row) => {
        const info = lookupAccount(index, String(row.code || '').slice(0, 4));
        return info && info.category === 'profit';
      })
      .reduce((total, row) => total + (row.credit - row.debit), 0)
  );
  if (profitEnding !== 0 || profitOpening !== 0) {
    equity.push({
      code: '',
      name: '本年利润（未结转损益）',
      ending: profitEnding,
      opening: profitOpening,
    });
  }

  const assetTotal = round2(sum(assets.map((row) => row.ending)));
  const liabilityTotal = round2(sum(liabilities.map((row) => row.ending)));
  const equityTotal = round2(sum(equity.map((row) => row.ending)));
  const diff = round2(assetTotal - round2(liabilityTotal + equityTotal));

  return {
    assets,
    liabilities,
    equity,
    assetTotal,
    liabilityTotal,
    equityTotal,
    balanced: near(assetTotal, round2(liabilityTotal + equityTotal)),
    unbalancedBy: diff,
  };
}
