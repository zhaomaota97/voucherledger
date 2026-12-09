import type { Voucher } from './types';
import type { OpeningRow } from './opening';

const round2 = (value: number) => Math.round(value * 100) / 100;

export interface CashFlowRow {
  name: string;
  current: number;
  ytd: number;
  indent: number;
  bold?: boolean;
}

type Direction = 'in' | 'out';

const CASH_PREFIXES = ['1001', '1002', '1012'];

const isCash = (code: string) => CASH_PREFIXES.some((prefix) => code.startsWith(prefix));
const hit = (code: string, prefixes: string[]) => prefixes.some((prefix) => code.startsWith(prefix));

/** 按「对方科目 + 现金方向」推定现金流量项目 */
export function classifyCashFlow(contraCode: string, direction: Direction): string {
  const code = contraCode || '';
  if (direction === 'in') {
    if (hit(code, ['1122', '6001', '6051', '2203', '2202'])) return '销售商品、提供劳务收到的现金';
    if (hit(code, ['2221'])) return '收到的税费返还';
    if (hit(code, ['2001', '2501'])) return '取得借款收到的现金';
    if (hit(code, ['4001', '4002'])) return '吸收投资收到的现金';
    if (hit(code, ['1221', '1123', '6601', '6602', '6711', '6301'])) return '收到其他与经营活动有关的现金';
    return '收到其他与经营活动有关的现金';
  }
  if (hit(code, ['2202', '1405', '1403', '1401', '6401', '6402'])) return '购买商品、接受劳务支付的现金';
  if (hit(code, ['2211'])) return '支付给职工以及为职工支付的现金';
  if (hit(code, ['2221'])) return '支付的各项税费';
  if (hit(code, ['1601', '1602', '1701', '1801'])) return '购建固定资产、无形资产和其他长期资产支付的现金';
  if (hit(code, ['2001', '2501'])) return '偿还债务支付的现金';
  if (hit(code, ['4104'])) return '分配股利、利润或偿付利息支付的现金';
  if (hit(code, ['1123', '1221', '2241', '6601', '6602', '6603', '6711'])) return '支付其他与经营活动有关的现金';
  return '支付其他与经营活动有关的现金';
}

interface CashMovement {
  item: string;
  amount: number;
}

/** 从凭证里识别涉及现金/银行存款的分录，并按对方科目归类 */
export function collectCashMovements(vouchers: Voucher[]): CashMovement[] {
  const movements: CashMovement[] = [];

  vouchers
    .filter((voucher) => voucher.source !== 'closing')
    .forEach((voucher) => {
      const cashEntries = voucher.entries.filter((entry) => isCash(entry.accountCode));
      if (!cashEntries.length) return;

      const nonCash = voucher.entries.filter((entry) => !isCash(entry.accountCode));
      cashEntries.forEach((cashEntry) => {
        const net = round2(cashEntry.debit - cashEntry.credit);
        if (Math.abs(net) < 0.005) return;

        // 直接取金额最大的对方科目作为归类依据；一借一贷时就是唯一对方
        const contra = [...nonCash].sort(
          (left, right) =>
            Math.abs(right.debit - right.credit) - Math.abs(left.debit - left.credit)
        )[0];

        movements.push({
          item: classifyCashFlow(contra?.accountCode || '', net > 0 ? 'in' : 'out'),
          amount: net,
        });
      });
    });

  return movements;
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

/**
 * 直接法现金流量表：按凭证里现金科目与对方科目的对应关系推定。
 * 未在分录上打标的项目，一律归入「其他与经营活动有关的现金」。
 */
export function buildCashFlow(
  vouchers: Voucher[],
  opening: OpeningRow[] = []
): CashFlowRow[] {
  const movements = collectCashMovements(vouchers);
  const bucket = new Map<string, number>();
  movements.forEach((movement) => {
    bucket.set(movement.item, round2((bucket.get(movement.item) || 0) + movement.amount));
  });

  const pick = (...names: string[]) =>
    round2(names.reduce((total, name) => total + (bucket.get(name) || 0), 0));

  const operatingIn =
    pick('销售商品、提供劳务收到的现金') +
    pick('收到的税费返还') +
    pick('收到其他与经营活动有关的现金');
  const operatingOut =
    pick('购买商品、接受劳务支付的现金') +
    pick('支付给职工以及为职工支付的现金') +
    pick('支付的各项税费') +
    pick('支付其他与经营活动有关的现金');
  const investingIn =
    pick('收回投资收到的现金') +
    pick('取得投资收益收到的现金') +
    pick('处置固定资产、无形资产和其他长期资产收回的现金净额');
  const investingOut = pick('购建固定资产、无形资产和其他长期资产支付的现金');
  const financingIn = pick('吸收投资收到的现金') + pick('取得借款收到的现金');
  const financingOut = pick('偿还债务支付的现金') + pick('分配股利、利润或偿付利息支付的现金');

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
    push('处置固定资产、无形资产和其他长期资产收回的现金净额', bucket.get('处置固定资产、无形资产和其他长期资产收回的现金净额') || 0, 1);
    push('购建固定资产、无形资产和其他长期资产支付的现金', bucket.get('购建固定资产、无形资产和其他长期资产支付的现金') || 0, 1);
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
export function cashFlowClosing(vouchers: Voucher[], opening: OpeningRow[] = []): number {
  const rows = buildCashFlow(vouchers, opening);
  const last = rows[rows.length - 1];
  return last ? last.current : 0;
}

export const CASH_FLOW_INFLOW_ITEMS = INFLOW_ITEMS;
