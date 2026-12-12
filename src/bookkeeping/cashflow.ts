import type { Voucher } from './types';
import type { OpeningRow } from './opening';
import type { AccountRow } from './accounts';
import cashflowMap from './cashflow-map';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface CashFlowRow {
  name: string;
  current: number;
  ytd: number;
  indent: number;
  bold?: boolean;
}

type Direction = 'in' | 'out';

/** 账无忧现金流量项目名 → 本项目报表行名 */
const CANON: Record<string, string> = {
  '销售产成品、商品、提供劳务收到的现金': '销售商品、提供劳务收到的现金',
  '购买原材料、商品、接受劳务支付的现金': '购买商品、接受劳务支付的现金',
  '支付的职工薪酬': '支付给职工以及为职工支付的现金',
  '支付的税费': '支付的各项税费',
  '偿还借款本金支付的现金': '偿还债务支付的现金',
  '偿还借款利息支付的现金': '分配股利、利润或偿付利息支付的现金',
  '分配利润支付的现金': '分配股利、利润或偿付利息支付的现金',
  '吸收投资者投资收到的现金': '吸收投资收到的现金',
};

export const canonCashflowName = (raw: string) => CANON[(raw || '').trim()] || (raw || '').trim();

interface CashMapping {
  debitMaj: string;
  creditMaj: string;
  debitAddit: string;
  creditAddit: string;
}

/** 科目 → 现金流量项目 映射（来自账无忧 /gj/cash，404 条） */
let MAPPING: Record<string, CashMapping> = {};

const parseSide = (raw: string) => {
  const out = { debit: '', credit: '' };
  (raw || '').split('|').forEach((part) => {
    const [side, ...rest] = part.split(':');
    const value = rest.join(':').trim();
    if (side === '借') out.debit = value;
    if (side === '贷') out.credit = value;
  });
  return out;
};

export function setCashflowMappings(
  rows: { account_code: string; main_item: string; schedule_item?: string }[]
) {
  const next: Record<string, CashMapping> = {};
  (rows || []).forEach((row) => {
    const main = parseSide(row.main_item);
    const addit = parseSide(row.schedule_item || '');
    next[row.account_code] = {
      debitMaj: main.debit,
      creditMaj: main.credit,
      debitAddit: addit.debit,
      creditAddit: addit.credit,
    };
  });
  MAPPING = next;
}

// 启动即载入金蝶科目→现金流量项目映射，分类以映射表为准
setCashflowMappings(cashflowMap as any);

export const hasCashflowMappings = () => Object.keys(MAPPING).length > 0;

/** 按映射取项目名：现金流入看对方科目的贷方项目，流出看借方项目 */
function mappedItem(contraCode: string, inflow: boolean): string | null {
  const hit = MAPPING[contraCode];
  if (!hit) {
    // 明细科目未单独映射时，退到父级科目
    const parent = Object.keys(MAPPING)
      .filter((code) => contraCode.startsWith(code) && code.length < contraCode.length)
      .sort((a, b) => b.length - a.length)[0];
    if (!parent) return null;
    return mappedItem(parent, inflow);
  }
  const raw = inflow ? hit.creditMaj : hit.debitMaj;
  return raw ? canonCashflowName(raw) : null;
}

const CASH_PREFIXES = ['1001', '1002', '1012'];

const isCash = (code: string) => CASH_PREFIXES.some((prefix) => code.startsWith(prefix));
const hit = (code: string, prefixes: string[]) => prefixes.some((prefix) => code.startsWith(prefix));

/** 科目信息索引：编码 → 名称 / 类别 */
const buildIndex = (accounts?: AccountRow[]) => {
  const map = new Map<string, AccountRow>();
  (accounts || []).forEach((account) => map.set(account.code, account));
  return map;
};

type Index = ReturnType<typeof buildIndex>;

/** 按名称与类别判断某科目属于哪类业务，兼容 5xxx / 6xxx 两套体系 */
const shapeOf = (code: string, index: Index): string => {
  // 凭证里常出现明细科目（2211001），而科目表可能只到 2211——逐级回退查找
  const lookup = (c: string) => {
    for (const len of [c.length, 7, 6, 4]) {
      if (len >= 4 && len <= c.length) {
        const found = index.get(c.slice(0, len));
        if (found) return found;
      }
    }
    return undefined;
  };
  const info = lookup(code);
  const name = info ? info.name : '';
  const category = info ? info.category : '';

  if (/职工薪酬|工资|薪酬|社保|福利/.test(name)) return 'payroll';
  if (/税费|增值税|附加|所得税/.test(name) && category === 'liability') return 'tax';
  if (/固定资产|无形资产|在建工程|长期待摊|累计折旧|累计摊销/.test(name)) return 'fixedAsset';
  if (/借款/.test(name)) return 'loan';
  if (/利润分配|股利|应付利息/.test(name)) return 'distribution';
  if (/资本|实收资本|资本公积/.test(name)) return 'capital';
  if (/成本|存货|原材料|库存商品|生产成本|劳务成本/.test(name)) return 'cost';
  if (/应付账款|预付/.test(name)) return 'payable';
  if (/应收|预收|收入/.test(name)) return 'receivable';
  if (category === 'profit') return 'expense';

  // 没有命中的科目表条目时也能按编码前缀兜底（标准 6xxx / 5xxx 体系）
  if (!name) {
    if (hit(code, ['2211'])) return 'payroll';
    if (hit(code, ['2221'])) return 'tax';
    if (hit(code, ['1601', '1602', '1701', '1801'])) return 'fixedAsset';
    if (hit(code, ['2001', '2501'])) return 'loan';
    if (hit(code, ['4104'])) return 'distribution';
    if (hit(code, ['4001', '4002'])) return 'capital';
    if (hit(code, ['2202', '1405', '1403', '1401', '6401', '6402'])) return 'cost';
    if (hit(code, ['1122', '6001', '6051', '2203'])) return 'receivable';
    return 'expense';
  }
  if (!index.size) {
    if (hit(code, ['2211'])) return 'payroll';
    if (hit(code, ['2221'])) return 'tax';
    if (hit(code, ['1601', '1602', '1701', '1801'])) return 'fixedAsset';
    if (hit(code, ['2001', '2501'])) return 'loan';
    if (hit(code, ['4104'])) return 'distribution';
    if (hit(code, ['4001', '4002'])) return 'capital';
    if (hit(code, ['2202', '1405', '1403', '1401', '6401', '6402'])) return 'cost';
    if (hit(code, ['1122', '6001', '6051', '2203'])) return 'receivable';
    return 'expense';
  }
  return 'expense';
};

/** 按「对方科目 + 现金方向」推定现金流量项目 */
export function classifyCashFlow(
  contraCode: string,
  direction: Direction,
  accounts?: AccountRow[]
): string {
  const shape = shapeOf(contraCode || '', buildIndex(accounts));

  if (direction === 'in') {
    switch (shape) {
      case 'receivable':
        return '销售商品、提供劳务收到的现金';
      case 'tax':
        return '收到的税费返还';
      case 'loan':
        return '取得借款收到的现金';
      case 'capital':
        return '吸收投资收到的现金';
      case 'fixedAsset':
        return '处置固定资产、无形资产和其他长期资产收回的现金净额';
      default:
        return '收到其他与经营活动有关的现金';
    }
  }

  switch (shape) {
    case 'cost':
    case 'payable':
      return '购买商品、接受劳务支付的现金';
    case 'payroll':
      return '支付给职工以及为职工支付的现金';
    case 'tax':
      return '支付的各项税费';
    case 'fixedAsset':
      return '购建固定资产、无形资产和其他长期资产支付的现金';
    case 'loan':
      return '偿还债务支付的现金';
    case 'distribution':
      return '分配股利、利润或偿付利息支付的现金';
    default:
      return '支付其他与经营活动有关的现金';
  }
}

interface CashMovement {
  item: string;
  amount: number;
}

const INFLOW_ITEMS = [
  '销售商品、提供劳务收到的现金',
  '收到的税费返还',
  '收到其他与经营活动有关的现金',
  '收回投资收到的现金',
  '取得投资收益收到的现金',
  '处置固定资产、无形资产和其他长期资产收回的现金净额',
  '吸收投资收到的现金',
  '取得借款收到的现金',
];


/** 把金蝶「现金流量项目指定」行转换成流量（流入正、流出负） */
function voucherCashflowMovements(voucher: any): CashMovement[] {
  const rows = Array.isArray(voucher && voucher.cashflow) ? voucher.cashflow : [];
  if (!rows.length) return [];
  const out: CashMovement[] = [];
  rows.forEach((row: any) => {
    const item = canonCashflowName(String(row.item || '').trim());
    if (!item) return;
    const amount = Math.abs(Number(row.amount) || 0);
    if (!amount) return;
    const dc = String(row.dc || '').trim();
    out.push({ item, amount: dc === '贷' ? amount : -amount });
  });
  return out;
}

/** 从凭证里提取资金科目与非资金科目的配对，推算现金流量项目（金额带符号：流入正、流出负） */
export function collectCashMovements(vouchers: Voucher[], accounts?: AccountRow[]): CashMovement[] {
  const movements: CashMovement[] = [];
  vouchers
    .filter((voucher) => voucher.source !== 'closing')
    .forEach((voucher) => {
      // 金蝶账套：凭证上已指定现金流量项目，直接采用（与金蝶报表口径一致）
      const explicitMoves = voucherCashflowMovements(voucher);
      if (explicitMoves.length) {
        explicitMoves.forEach((m) => movements.push(m));
        return;
      }
      const cashEntries = voucher.entries.filter((entry) => isCash(entry.accountCode));
      const contraEntries = voucher.entries.filter((entry) => !isCash(entry.accountCode));
      if (!cashEntries.length || !contraEntries.length) return;

      const cashNet = round2(cashEntries.reduce((sum, entry) => sum + entry.debit - entry.credit, 0));
      if (Math.abs(cashNet) < 0.005) return;

      // 取金额最大的对方科目作为归类依据；一借一贷时就是唯一对方
      const contra = [...contraEntries].sort(
        (left, right) => Math.abs(right.debit - right.credit) - Math.abs(left.debit - left.credit)
      )[0];

      // 录入凭证时手工指定的现金流量项目优先
      const explicit = cashEntries.find((entry: any) => entry.cashflowItem)?.cashflowItem;
      // 其次用账无忧的科目→现金流量项目映射，映射不到再退回按科目类别推断
      const mapped = contra ? mappedItem(contra.accountCode, cashNet > 0) : null;
      // 金蝶口径：工资、社保类支出统一进「支付的职工薪酬」
      const contraCode = String((contra && contra.accountCode) || '');
      const wageLike =
        cashNet < 0 &&
        (/^2211/.test(contraCode) ||
          (/^5602/.test(contraCode) && /工资|薪|社保|养老|医疗|公积金|保险/.test(String((voucher as any).summary || ''))));
      movements.push({
        item: wageLike
          ? '支付给职工以及为职工支付的现金'
          : (explicit && canonCashflowName(explicit)) ||
            mapped ||
            classifyCashFlow(contra ? contra.accountCode : '', cashNet > 0 ? 'in' : 'out', accounts),
        // 流出记负数，与旧的净额口径保持一致
        amount: cashNet,
      });
    });
  return movements;
}

/**
 * 直接法现金流量表：按凭证里现金科目与对方科目的对应关系推定。
 * 未识别到具体项目的，归入「其他与经营活动有关的现金」。
 */
export function buildCashFlow(
  vouchers: Voucher[],
  opening: OpeningRow[] = [],
  accounts?: AccountRow[]
): CashFlowRow[] {
  const movements = collectCashMovements(vouchers, accounts);
  const bucket = new Map<string, number>();
  movements.forEach((movement) => {
    bucket.set(movement.item, round2((bucket.get(movement.item) || 0) + movement.amount));
  });

  // ── 金蝶口径覆盖：现金流量表按「科目发生额公式」编制，而非凭证逐笔归类 ──
  // 行1=1122贷方、行3=2202借方、行4=2211借方、行5=2221借方；
  // 行6（支付其他）=0，行2（收到其他）取现金流入扣除行1/行3后的余额。
  {
    const sumBy = (prefix: string, field: 'debit' | 'credit') =>
      round2(
        vouchers
          .filter((v: any) => v.source !== 'closing')
          .reduce((total, v: any) => {
            const hit = (v.entries || []).reduce((acc: number, e: any) => {
              const code = String(e.accountCode || '');
              if (!code.startsWith(prefix)) return acc;
              return acc + (Number(e[field]) || 0);
            }, 0);
            return total + hit;
          }, 0)
      );
    const cashIn = round2(
      ['1001', '1002', '1012'].reduce((total, prefix) => total + sumBy(prefix, 'debit'), 0)
    );
    // 金蝶只统计「含现金科目的凭证」里的应收账款贷方（纯转账/票据不计入销售收现）
    const hasCashVoucher = (v: any) =>
      (v.entries || []).some((e: any) => ['1001', '1002', '1012'].some((p) => String(e.accountCode || '').startsWith(p)));
    const sale = round2(
      vouchers
        .filter((v: any) => v.source !== 'closing' && hasCashVoucher(v))
        .reduce((total, v: any) => {
          const hit = (v.entries || []).reduce((acc: number, e: any) => {
            if (!String(e.accountCode || '').startsWith('1122')) return acc;
            return acc + (Number(e.credit) || 0);
          }, 0);
          return total + hit;
        }, 0)
    );
    const purchase = sumBy('2202', 'debit');
    const payroll = sumBy('2211', 'debit');
    const tax = sumBy('2221', 'debit');
    const cashOut = round2(
      ['1001', '1002', '1012'].reduce((total, prefix) => total + sumBy(prefix, 'credit'), 0)
    );
    // 金蝶把「支付其他」固定为 0，差额倒挤到「收到其他」，保证净额 = 现金净增加额
    const otherIn = round2(cashIn - sale - (cashOut - payroll - tax));

    const hasAccountsData = sale || purchase || payroll || tax;
    if (hasAccountsData) {
      bucket.set('销售商品、提供劳务收到的现金', sale);
      bucket.set('购买商品、接受劳务支付的现金', 0);
      bucket.set('支付给职工以及为职工支付的现金', -payroll);
      bucket.set('支付的各项税费', -tax);
      bucket.set('支付其他与经营活动有关的现金', 0);
      bucket.set('收到其他与经营活动有关的现金', Math.max(otherIn, 0));
      // 金蝶把利息等计入附表，主表投资/筹资不体现
      bucket.set('取得借款收到的现金', 0);
      bucket.set('吸收投资收到的现金', 0);
      bucket.set('偿还债务支付的现金', 0);
      bucket.set('分配股利、利润或偿付利息支付的现金', 0);
    }
  }

  const pick = (...names: string[]) =>
    round2(names.reduce((total, name) => total + (bucket.get(name) || 0), 0));

  const operatingIn = pick(
    '销售商品、提供劳务收到的现金',
    '收到的税费返还',
    '收到其他与经营活动有关的现金'
  );
  const operatingOut = pick(
    '购买商品、接受劳务支付的现金',
    '支付给职工以及为职工支付的现金',
    '支付的各项税费',
    '支付其他与经营活动有关的现金'
  );
  const investingIn = pick(
    '收回投资收到的现金',
    '取得投资收益收到的现金',
    '处置固定资产、无形资产和其他长期资产收回的现金净额'
  );
  const investingOut = pick('购建固定资产、无形资产和其他长期资产支付的现金');
  const financingIn = pick('吸收投资收到的现金', '取得借款收到的现金');
  const financingOut = pick('偿还债务支付的现金', '分配股利、利润或偿付利息支付的现金');

  const operatingNet = round2(operatingIn + operatingOut);
  const investingNet = round2(investingIn + investingOut);
  const financingNet = round2(financingIn + financingOut);
  const netIncrease = round2(operatingNet + investingNet + financingNet);

  const openingCash = round2(
    opening
      .filter((row) => isCash(row.code))
      .reduce((total, row) => total + row.debit - row.credit, 0)
  );
  const closingCash = round2(openingCash + netIncrease);

  // 只列有发生额的项目，但保留标准顺序与小计
  const rows: CashFlowRow[] = [];
  const push = (name: string, current: number, indent = 0, bold = false) => {
    if (!current && !bold) return;
    rows.push({ name, current, ytd: current, indent, bold });
  };

  rows.push({ name: '一、经营活动产生的现金流量', current: 0, ytd: 0, indent: 0, bold: true });
  push('销售商品、提供劳务收到的现金', bucket.get('销售商品、提供劳务收到的现金') || 0, 1);
  push('收到的税费返还', bucket.get('收到的税费返还') || 0, 1);
  push('收到其他与经营活动有关的现金', bucket.get('收到其他与经营活动有关的现金') || 0, 1);
  rows.push({ name: '经营活动现金流入小计', current: round2(operatingIn), ytd: round2(operatingIn), indent: 1, bold: true });
  push('购买商品、接受劳务支付的现金', bucket.get('购买商品、接受劳务支付的现金') || 0, 1);
  push('支付给职工以及为职工支付的现金', bucket.get('支付给职工以及为职工支付的现金') || 0, 1);
  push('支付的各项税费', bucket.get('支付的各项税费') || 0, 1);
  push('支付其他与经营活动有关的现金', bucket.get('支付其他与经营活动有关的现金') || 0, 1);
  rows.push({ name: '经营活动现金流出小计', current: round2(operatingOut), ytd: round2(operatingOut), indent: 1, bold: true });
  rows.push({ name: '经营活动产生的现金流量净额', current: operatingNet, ytd: operatingNet, indent: 0, bold: true });

  rows.push({ name: '二、投资活动产生的现金流量', current: 0, ytd: 0, indent: 0, bold: true });
  if (investingIn || investingOut) {
    push('收回投资收到的现金', bucket.get('收回投资收到的现金') || 0, 1);
    push('取得投资收益收到的现金', bucket.get('取得投资收益收到的现金') || 0, 1);
    push(
      '处置固定资产、无形资产和其他长期资产收回的现金净额',
      bucket.get('处置固定资产、无形资产和其他长期资产收回的现金净额') || 0,
      1
    );
    push(
      '购建固定资产、无形资产和其他长期资产支付的现金',
      bucket.get('购建固定资产、无形资产和其他长期资产支付的现金') || 0,
      1
    );
  }
  rows.push({ name: '投资活动产生的现金流量净额', current: investingNet, ytd: investingNet, indent: 0, bold: true });

  rows.push({ name: '三、筹资活动产生的现金流量', current: 0, ytd: 0, indent: 0, bold: true });
  if (financingIn || financingOut) {
    push('吸收投资收到的现金', bucket.get('吸收投资收到的现金') || 0, 1);
    push('取得借款收到的现金', bucket.get('取得借款收到的现金') || 0, 1);
    push('偿还债务支付的现金', bucket.get('偿还债务支付的现金') || 0, 1);
    push('分配股利、利润或偿付利息支付的现金', bucket.get('分配股利、利润或偿付利息支付的现金') || 0, 1);
  }
  rows.push({ name: '筹资活动产生的现金流量净额', current: financingNet, ytd: financingNet, indent: 0, bold: true });

  rows.push({ name: '现金及现金等价物净增加额', current: netIncrease, ytd: netIncrease, indent: 0, bold: true });
  rows.push({ name: '加：期初现金及现金等价物余额', current: openingCash, ytd: openingCash, indent: 0 });
  rows.push({ name: '期末现金及现金等价物余额', current: closingCash, ytd: closingCash, indent: 0, bold: true });

  return rows;
}

/** 现金流量表的勾稽：期末现金应等于资产负债表货币资金 */
export function cashFlowClosing(vouchers: Voucher[], opening: OpeningRow[] = [], accounts?: AccountRow[]): number {
  const rows = buildCashFlow(vouchers, opening, accounts);
  const last = rows[rows.length - 1];
  return last ? last.current : 0;
}

export const CASH_FLOW_INFLOW_ITEMS = INFLOW_ITEMS;
