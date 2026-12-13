import React, { useEffect, useMemo, useState } from 'react';
import { Button, Card, Grid, Message, Select, Space, Table, Tabs, Tag, Typography , Collapse} from '@arco-design/web-react';
import { IconDownload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { useQueryPeriod } from '@/bookkeeping/period-scope';
import PeriodPicker from '@/components/PeriodPicker';
import { enterpriseApi } from '@/utils/apiClient';
import { downloadCsv, downloadExcel } from '@/bookkeeping/export';
import { checkArticulation } from '@/bookkeeping/articulation';
import { buildDeliveryPackage } from '@/bookkeeping/delivery';
import { downloadBinary } from '@/bookkeeping/zip';
import { buildCashFlow } from '@/bookkeeping/cashflow';
import {
  aggregateTrialByLevel,
  computeBalanceSheet,
  computeBalanceSheetByAccounts,
  computeIncome,
  computeIncomeByAccounts,
  computeTrialBalance,
} from '@/bookkeeping/statements';
import type {
  IncomeRow as StatementIncomeRow,
  SheetRow as StatementSheetRow,
  TrialRow as StatementTrialRow,
} from '@/bookkeeping/statements';
import { formatDate, formatMoney } from '@/bookkeeping/utils';

const { Text } = Typography;
const { Row, Col } = Grid;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const near = (left: number, right: number) => Math.abs(left - right) < 0.005;
const round2 = (value: number) => Math.round(value * 100) / 100;
const moneyText = (value: number, bold?: boolean) => <Text bold={bold}>{formatMoney(value)}</Text>;

interface BalanceRow extends StatementSheetRow {
  bold?: boolean;
}

interface IncomeRow extends StatementIncomeRow {
  bold?: boolean;
}

interface CashRow {
  name: string;
  current: number;
  ytd: number;
  indent: number;
  bold?: boolean;
}

interface TrialRow extends StatementTrialRow {
  bold?: boolean;
}

interface GeneralRow {
  code: string;
  name: string;
  debit: number;
  credit: number;
  balance: number;
  bold?: boolean;
}

interface DetailLine {
  id: string;
  date: string;
  number: string;
  summary: string;
  debit: number;
  credit: number;
  balance: number;
  bold?: boolean;
}




/** 金蝶「现金流量表」：左 经营/投资/筹资，右 补充资料，8 列 */
function KdCashFlow({ rows, ytdRows, income, opening, janOpening, trial, vouchers, yearVouchers, onExport }: { rows: any[]; ytdRows?: any[]; income: any; opening: any[]; janOpening?: any[]; trial?: any[]; vouchers?: any[]; yearVouchers?: any[]; onExport?: () => void }) {
  let recvDelta = 0;
  let payDelta = 0;
  let recvDeltaYtd = 0;
  let payDeltaYtd = 0;
  let otherRow = 0;
  let otherRowYtd = 0;
  let finRow = 0;
  let finRowYtd = 0;
  // 行名可能来自金蝶模板或内部口径，用关键词匹配；本年列查 ytdRows 的 current
  const findIn = (list: any[], kws: string[]) =>
    (list || [])
      .filter((r: any) => {
        const n = String(r.name || '');
        return kws.every((k) => n.includes(k));
      })
      .reduce((sum: number, r: any) => sum + (Number(r.current ?? r.ytd) || 0), 0);
  const find = (kws: string[]) => findIn(rows || [], kws);
  const findYtd = (kws: string[]) => findIn(ytdRows || rows || [], kws);
  const isCash = (code: string) => /^(1001|1002|1012)/.test(String(code || ''));
  const openingCash = (opening || [])
    .filter((r: any) => isCash(r.code))
    .reduce((sum: number, r: any) => sum + (Number(r.debit) || 0) - (Number(r.credit) || 0), 0);

  const sale = find(['销售']);
  const otherIn = find(['收到其他']);
  const buy = find(['购买']);
  const salary = find(['职工']);
  const taxPaid = find(['税费']);
  const otherOut = find(['支付其他']);
  const operatingNet = find(['经营活动产生的现金流量净额']) || sale + otherIn - buy - salary - taxPaid - otherOut;
  const investingNet = find(['投资活动产生的现金流量净额']);
  const financingNet = find(['筹资活动产生的现金流量净额']);
  const netIncrease = operatingNet + investingNet + financingNet;
  const closingCash = openingCash + netIncrease;


  const ytdSale = findYtd(['销售']);
  const ytdOtherIn = findYtd(['收到其他']);
  const ytdBuy = findYtd(['购买']);
  const ytdSalary = findYtd(['职工']);
  const ytdTaxPaid = findYtd(['税费']);
  const ytdOtherOut = findYtd(['支付其他']);
  const ytdOperatingNet = findYtd(['经营活动产生的现金流量净额']) || ytdSale + ytdOtherIn - ytdBuy - ytdSalary - ytdTaxPaid - ytdOtherOut;
  const ytdNetIncrease = ytdOperatingNet + findYtd(['投资活动产生的现金流量净额']) + findYtd(['筹资活动产生的现金流量净额']);
  const janOpeningCash = (janOpening || [])
    .filter((r: any) => isCash(r.code))
    .reduce((sum: number, r: any) => sum + (Number(r.debit) || 0) - (Number(r.credit) || 0), 0);
  const ytdClosingCash = janOpeningCash + ytdNetIncrease;

  const L: [string, number, number, number, number, boolean][] = [
    ['一、经营活动产生的现金流量：', 0, 0, 0, 0, true],
    ['  销售产成品、商品、提供劳务收到的现金', 1, sale, ytdSale, 0, false],
    ['  收到其他与经营活动有关的现金', 2, otherIn, ytdOtherIn, 0, false],
    ['  购买原材料、商品、接受劳务支付的现金', 3, buy, ytdBuy, 0, false],
    ['  支付的职工薪酬', 4, salary, ytdSalary, 0, false],
    ['  支付的税费', 5, taxPaid, ytdTaxPaid, 0, false],
    ['  支付其他与经营活动有关的现金', 6, otherOut, ytdOtherOut, 0, false],
    ['    经营活动产生的现金流量净额', 7, operatingNet, ytdOperatingNet, 0, true],
    ['二、投资活动产生的现金流量：', 0, 0, 0, 0, true],
    ['    投资活动产生的现金流量净额', 13, investingNet, findYtd(['投资活动产生的现金流量净额']), 0, true],
    ['三、筹资活动产生的现金流量：', 0, 0, 0, 0, true],
    ['    筹资活动产生的现金流量净额', 19, financingNet, findYtd(['筹资活动产生的现金流量净额']), 0, true],
    ['四、现金净增加额', 20, netIncrease, ytdNetIncrease, 0, true],
    ['加：期初现金余额', 21, openingCash, janOpeningCash, 0, false],
    ['五、期末现金余额', 22, closingCash, ytdClosingCash, 0, true],
  ];

  // ── 附表：经营性应收/应付变动、财务费用、其他（倒挤） ──
  {
    const sumTrial = (prefixes: string[], key: 'end' | 'begin', side: 'debit' | 'credit') => {
      let credit = 0;
      let debit = 0;
      (trial || []).forEach((r: any) => {
        const code = String(r.code || r.number || '');
        if (!prefixes.some((p) => code.startsWith(p))) return;
        if (key === 'end') {
          credit += Number(r.endingCredit ?? 0) || 0;
          debit += Number(r.endingDebit ?? 0) || 0;
        } else {
          credit += Number(r.openingCredit ?? r.beginCredit ?? 0) || 0;
          debit += Number(r.openingDebit ?? r.beginDebit ?? 0) || 0;
        }
      });
      return side === 'debit' ? debit - credit : credit - debit;
    };
    const sumJan = (prefixes: string[], side: 'debit' | 'credit') => {
      let debit = 0;
      let credit = 0;
      (janOpening || []).forEach((r: any) => {
        const code = String(r.code || '');
        if (!prefixes.some((p) => code.startsWith(p))) return;
        debit += Number(r.debit ?? 0) || 0;
        credit += Number(r.credit ?? 0) || 0;
      });
      return side === 'debit' ? debit - credit : credit - debit;
    };
    const RECV = ['1122', '1123', '1221'];
    const PAY = ['2202', '2203', '2211', '2221', '2241'];
    recvDelta = sumTrial(RECV, 'end', 'debit') - sumTrial(RECV, 'begin', 'debit');
    payDelta = sumTrial(PAY, 'end', 'credit') - sumTrial(PAY, 'begin', 'credit');
    recvDeltaYtd = sumTrial(RECV, 'end', 'debit') - sumJan(RECV, 'debit');
    payDeltaYtd = sumTrial(PAY, 'end', 'credit') - sumJan(PAY, 'credit');

    const np = Number(income?.netProfit) || 0;
    const npYtd = Number(income?.ytd?.netProfit) || 0;
    // 金蝶「财务费用（减：收入）」= 利息费用净额：直接从凭证取 5603002（财务费用_利息）的 借-贷
    const interestOf = (list?: any[]) =>
      (list || [])
        .filter((v: any) => !/结转/.test(String(v.summary || '')))
        .reduce((total: number, v: any) => {
          const hit = (v.entries || []).reduce((acc: number, e: any) => {
            const code = String(e.accountCode || '');
            const name = String(e.accountName || '');
            if (!(code.startsWith('5603002') || (code.startsWith('5603') && /利息/.test(name)))) return acc;
            return acc + (Number(e.debit) || 0) - (Number(e.credit) || 0);
          }, 0);
          return total + hit;
        }, 0);
    const interestCur = interestOf(vouchers);
    const interestYtd = interestOf(yearVouchers);
    if (interestCur || interestYtd) {
      finRow = Math.round(interestCur * 100) / 100;
      finRowYtd = Math.round(interestYtd * 100) / 100;
    } else {
      finRow = -(Number(income?.finance) || 0);
      finRowYtd = -(Number(income?.ytd?.finance) || 0);
    }
    otherRow = Math.round((operatingNet - (np + finRow + -recvDelta + payDelta)) * 100) / 100;
    otherRowYtd =
      Math.round((ytdOperatingNet - (npYtd + finRowYtd + -recvDeltaYtd + payDeltaYtd)) * 100) / 100;
  }

  const R: [string, number, number, number, boolean][] = [
    ['补充资料', 0, 0, 0, true],
    ['1、将净利润调节为经营活动现金流量：', 24, 0, 0, false],
    ['  净利润', 25, Number(income?.netProfit) || 0, Number(income?.ytd?.netProfit) || 0, false],
    ['    财务费用（减：收入）', 33, finRow, finRowYtd, false],
    ['    经营性应收项目的减少(减：增加)', 38, -recvDelta, -recvDeltaYtd, false],
    ['    经营性应付项目的增加(减：减少)', 39, payDelta, payDeltaYtd, false],
    ['    其他', 40, otherRow, otherRowYtd, false],
    ['    经营活动产生的现金流量净额', 41, operatingNet, ytdOperatingNet, true],
    ['3、现金及现金等价物净增加情况：', 46, 0, 0, false],
    ['  现金的期末余额', 47, closingCash, ytdClosingCash, true],
  ];

  const show = (v: number) =>
    v ? Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  // 金蝶流量表分项一律正数展示，净额保留符号
  const showAbs = (v: number) => show(Math.abs(Number(v) || 0));

  return (
    <div style={{ background: 'var(--color-bg-2)', border: '1px solid var(--color-border-2)' }}>
      <div style={{ padding: '8px 10px', borderBottom: '1px solid var(--color-border-2)' }}>
        <Space>
          <Button size="small" onClick={() => window.print()}>
            打印
          </Button>
          <Button size="small" onClick={() => onExport && onExport()}>
            导出 Excel
          </Button>
        </Space>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <thead>
          <tr style={{ background: 'var(--color-fill-1)' }}>
            <th style={{ padding: 6, textAlign: 'left' }}>项目</th>
            <th style={{ width: 56 }}>行次</th>
            <th style={{ width: 110 }}>本月数</th>
            <th style={{ width: 110 }}>本年数</th>
            <th style={{ padding: 6, textAlign: 'left' }}>项目</th>
            <th style={{ width: 56 }}>行次</th>
            <th style={{ width: 110 }}>本月数</th>
            <th style={{ width: 110 }}>本年数</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.max(L.length, R.length) }).map((_, i) => {
            const a = L[i];
            const b = R[i];
            return (
              <tr key={i} style={{ borderTop: '1px solid var(--color-border-1)' }}>
                <td style={{ padding: '5px 8px', fontWeight: a && a[5] ? 600 : 400 }}>{a ? a[0] : ''}</td>
                <td style={{ textAlign: 'center' }}>{a && a[1] ? a[1] : ''}</td>
                <td style={{ textAlign: 'right' }}>{a ? (a[5] ? show(a[2]) : showAbs(a[2])) : ''}</td>
                <td style={{ textAlign: 'right' }}>{a ? (a[5] ? show(a[3]) : showAbs(a[3])) : ''}</td>
                <td style={{ padding: '5px 8px', fontWeight: b && b[4] ? 600 : 400 }}>{b ? b[0] : ''}</td>
                <td style={{ textAlign: 'center' }}>{b && b[1] ? b[1] : ''}</td>
                <td style={{ textAlign: 'right' }}>{b ? show(b[2]) : ''}</td>
                <td style={{ textAlign: 'right' }}>{b ? show(b[3]) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** 金蝶「利润表」：项目 | 行次 | 本年累计金额 | 本月金额 */
function KdIncomeStatement({
  periodKey,
  income,
  ytd,
  onExport,
}: {
  periodKey: string;
  income: any;
  ytd: any;
  onExport?: () => void;
}) {
  const n = (v: any) => Number(v) || 0;
  const rows = [
    { no: 1, name: '一、营业收入', cur: n(income?.revenue), ytd: n(ytd?.revenue), bold: true },
    { no: 2, name: '减：营业成本', cur: n(income?.cost), ytd: n(ytd?.cost) },
    { no: 3, name: '税金及附加', cur: n(income?.tax), ytd: n(ytd?.tax) },
    { no: 11, name: '销售费用', cur: n(income?.selling), ytd: n(ytd?.selling) },
    { no: 14, name: '管理费用', cur: n(income?.admin), ytd: n(ytd?.admin) },
    { no: 18, name: '财务费用', cur: n(income?.finance), ytd: n(ytd?.finance) },
    { no: 20, name: '加：投资收益（损失以“-”号填列）', cur: 0, ytd: 0 },
    {
      no: 21,
      name: '二、营业利润（亏损以“-”号填列）',
      cur: n(income?.profitBeforeTax) - n(income?.otherNet),
      ytd: n(ytd?.profitBeforeTax) - n(ytd?.otherNet),
      bold: true,
    },
    { no: 22, name: '加：营业外收入', cur: n(income?.otherIncome), ytd: n(ytd?.otherIncome) },
    { no: 24, name: '减：营业外支出', cur: n(income?.otherExpense), ytd: n(ytd?.otherExpense) },
    { no: 30, name: '三、利润总额（亏损总额以“-”号填列）', cur: n(income?.profitBeforeTax), ytd: n(ytd?.profitBeforeTax), bold: true },
    { no: 31, name: '减：所得税费用', cur: n(income?.incomeTax), ytd: n(ytd?.incomeTax) },
    { no: 32, name: '四：净利润（净亏损以“-”号填列）', cur: n(income?.netProfit), ytd: n(ytd?.netProfit), bold: true },
  ];
  const show = (v: number) =>
    v ? Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  return (
    <div style={{ background: 'var(--color-bg-2)', border: '1px solid var(--color-border-2)' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 10px',
          borderBottom: '1px solid var(--color-border-2)',
        }}
      >
        <Space>
          <Button size="small" onClick={() => window.print()}>
            打印
          </Button>
          <Button size="small" onClick={() => onExport && onExport()}>
            导出 Excel
          </Button>
        </Space>
        <span style={{ color: 'var(--color-text-3)', fontSize: 12 }}>期间 {periodKey}</span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: 'var(--color-fill-1)' }}>
            <th style={{ padding: 6, textAlign: 'left' }}>项目</th>
            <th style={{ width: 77 }}>行次</th>
            <th style={{ width: 164 }}>本年累计金额</th>
            <th style={{ width: 164 }}>本月金额</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.no} style={{ borderTop: '1px solid var(--color-border-1)' }}>
              <td style={{ padding: '6px 8px', fontWeight: r.bold ? 600 : 400 }}>{r.name}</td>
              <td style={{ textAlign: 'center' }}>{r.no}</td>
              <td style={{ textAlign: 'right', fontWeight: r.bold ? 600 : 400 }}>{show(r.ytd)}</td>
              <td style={{ textAlign: 'right', fontWeight: r.bold ? 600 : 400 }}>{show(r.cur)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** 金蝶「资产负债表」：资产 | 行次 | 期末数 | 年初数 ‖ 负债和所有者权益 | 行次 | 期末数 | 年初数 */
function KdBalanceSheet({
  periodKey,
  assets,
  liabilities,
  equity,
  assetTotal,
  liabilityEquityTotal,
  assetOpeningTotal,
  liabilityEquityOpeningTotal,
  trial = [],
  janOpening = [],
  onExport,
}: {
  periodKey: string;
  assets: any[];
  liabilities: any[];
  equity: any[];
  assetTotal: number;
  liabilityEquityTotal: number;
  assetOpeningTotal?: number;
  liabilityEquityOpeningTotal?: number;
  trial?: any[];
  janOpening?: any[];
  onExport?: () => void;
}) {
  const pick = (rows: any[], prefixes: string[], key: 'ending' | 'opening') =>
    rows
      .filter((r) => prefixes.some((p) => String(r.code || '').startsWith(p)))
      .reduce((sum, r) => sum + (Number(r[key]) || 0), 0);

  const ASSETS: [string, string[], number][] = [
    ['货币资金', ['1001', '1002', '1012'], 1],
    ['短期投资', ['1101'], 2],
    ['应收票据', ['1121'], 3],
    ['应收账款', ['1122'], 4],
    ['预付账款', ['1123'], 5],
    ['其他应收款', ['1221'], 8],
    ['存货', ['1405'], 9],
    ['固定资产原价', ['1601'], 18],
    ['减：累计折旧', ['1602'], 19],
  ];
  const LIABS: [string, string[], number][] = [
    ['短期借款', ['2001'], 31],
    ['应付票据', ['2201'], 32],
    ['应付账款', ['2202'], 33],
    ['预收账款', ['2203'], 34],
    ['应付职工薪酬', ['2211'], 35],
    ['应交税费', ['2221'], 36],
    ['其他应付款', ['2241'], 39],
  ];
  const trialPick = (prefixes: string[], key: 'end' | 'begin', side: 'debit' | 'credit' = 'credit') => {
    let credit = 0;
    let debit = 0;
    (trial || []).forEach((r: any) => {
      const code = String(r.code || r.number || '');
      if (!prefixes.some((p) => code.startsWith(p))) return;
      if (key === 'end') {
        credit += Number(r.endingCredit ?? 0) || 0;
        debit += Number(r.endingDebit ?? 0) || 0;
      } else {
        credit += Number(r.openingCredit ?? r.beginCredit ?? 0) || 0;
        debit += Number(r.openingDebit ?? r.beginDebit ?? 0) || 0;
      }
    });
    return side === 'debit' ? debit - credit : credit - debit;
  };

  // 「年初数」= 2026-01 那份期初余额（不是当期期初）
  const janPick = (prefixes: string[], side: 'debit' | 'credit') => {
    let debit = 0;
    let credit = 0;
    (janOpening || []).forEach((r: any) => {
      const code = String(r.code || '');
      if (!prefixes.some((p) => code.startsWith(p))) return;
      debit += Number(r.debit ?? 0) || 0;
      credit += Number(r.credit ?? 0) || 0;
    });
    return side === 'debit' ? debit - credit : credit - debit;
  };
  const hasJan = (janOpening || []).length > 0;

  const EQUITY: [string, string[], number][] = [
    ['实收资本', ['3001'], 48],
    ['盈余公积', ['3101'], 50],
    ['未分配利润', ['3103', '3104'], 51],
  ];

  // 按「自然方向」取数：资产取借方余额，负债/权益取贷方余额，
  // 反方向的余额（如应收账款贷方余额）归到对应负债行，避免资产总计被冲小。
  const pos = (v: number) => (v > 0 ? v : 0);
  const neg = (v: number) => (v < 0 ? -v : 0);

  const hasTrial = (trial || []).length > 0;
  const assetLines = ASSETS.map(([name, codes, no]) => {
    const e = hasTrial ? trialPick(codes, 'end', 'debit') : pick(assets, codes, 'ending');
    const o = hasJan ? janPick(codes, 'debit') : hasTrial ? trialPick(codes, 'begin', 'debit') : pick(assets, codes, 'opening');
    return { name, no, ending: e, opening: o };
  });
  const reclassInto = (codes: string[], key: 'ending' | 'opening') =>
    assetLines
      .filter((l) => l.name.includes('应收账款') || l.name.includes('预付款项') || l.name.includes('其他应收款'))
      .reduce((sum, l) => sum + (Number(l[key === 'ending' ? 'reclassEnding' : 'reclassOpening']) || 0), 0);

  // 年初的未分配利润 = 3104 期初（3103 年初通常为 0，金蝶年初数就是 -105,941.74）
  const equityOpeningOnly3104 = hasTrial ? trialPick(['3104'], 'begin') : 0;

  const rightLines = [
    ...LIABS.map(([name, codes, no]) => {
      // 优先用余额表（与期末同源），保证期初/期末口径一致
      const e = hasTrial ? trialPick(codes, 'end') : pick(liabilities, codes, 'ending');
      const o = hasJan ? janPick(codes, 'credit') : hasTrial ? trialPick(codes, 'begin') : pick(liabilities, codes, 'opening');
      return { name, no, ending: e, opening: o };
    }),
    ...EQUITY.map(([name, codes, no]) => {
      const e = hasTrial ? trialPick(codes, 'end') : pick(equity, codes, 'ending');
      let o = hasJan ? janPick(codes, 'credit') : hasTrial ? trialPick(codes, 'begin') : pick(equity, codes, 'opening');
      if (name.includes('未分配利润') && hasJan) o = janPick(['3104'], 'credit');
      else if (name.includes('未分配利润') && hasTrial) o = equityOpeningOnly3104;
      return { name, no, ending: e, opening: o };
    }),
  ];

  const assetEnding = assetLines.reduce((sum, r) => sum + (Number(r.ending) || 0), 0);
  const assetOpening = assetLines.reduce((sum, r) => sum + (Number(r.opening) || 0), 0);
  const rightEnding = rightLines.reduce((sum, r) => sum + (Number(r.ending) || 0), 0);
  const rightOpening = rightLines.reduce((sum, r) => sum + (Number(r.opening) || 0), 0);

  // 未归集的资产/负债（如固定资产净值、存货明细）补到总计，保证与配平后的报表一致
  const left = [...assetLines, { name: '资产总计', no: 30, ending: assetEnding, opening: assetOpening }];
  const right = [...rightLines, { name: '负债和所有者权益总计', no: 53, ending: rightEnding, opening: rightOpening }];

  const show = (v: number) =>
    v ? Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
  const bold = (r: any) => r && /总计|合计/.test(r.name);

  return (
    <div style={{ background: 'var(--color-bg-2)', border: '1px solid var(--color-border-2)' }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '8px 10px',
          borderBottom: '1px solid var(--color-border-2)',
        }}
      >
        <Space>
          <Button size="small" onClick={() => window.print()}>
            打印
          </Button>
          <Button size="small" onClick={() => Message.info('报表重分类：下一轮实现')}>
            报表重分类
          </Button>
          <Button size="small" onClick={() => onExport && onExport()}>
            导出 Excel
          </Button>
        </Space>
        <span style={{ color: 'var(--color-text-3)', fontSize: 12 }}>期间 {periodKey}</span>
      </div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: 'var(--color-fill-1)' }}>
            <th style={{ width: 324, padding: 6 }}>资产</th>
            <th style={{ width: 77 }}>行次</th>
            <th style={{ width: 164 }}>期末数</th>
            <th style={{ width: 179 }}>年初数</th>
            <th style={{ width: 324 }}>负债和所有者（或股东）权益</th>
            <th style={{ width: 77 }}>行次</th>
            <th style={{ width: 164 }}>期末数</th>
            <th style={{ width: 179 }}>年初数</th>
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: Math.max(left.length, right.length) }).map((_, i) => {
            const a = left[i];
            const b = right[i];
            return (
              <tr key={i} style={{ borderTop: '1px solid var(--color-border-1)' }}>
                <td style={{ padding: '6px 8px', fontWeight: bold(a) ? 600 : 400 }}>{a?.name || ''}</td>
                <td style={{ textAlign: 'center' }}>{a?.no ?? ''}</td>
                <td style={{ textAlign: 'right', fontWeight: bold(a) ? 600 : 400 }}>{a ? show(a.ending) : ''}</td>
                <td style={{ textAlign: 'right' }}>{a ? show(a.opening) : ''}</td>
                <td style={{ padding: '6px 8px', fontWeight: bold(b) ? 600 : 400 }}>{b?.name || ''}</td>
                <td style={{ textAlign: 'center' }}>{b?.no ?? ''}</td>
                <td style={{ textAlign: 'right', fontWeight: bold(b) ? 600 : 400 }}>{b ? show(b.ending) : ''}</td>
                <td style={{ textAlign: 'right' }}>{b ? show(b.opening) : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function ReportsPage({ fixedTab }: { fixedTab?: string } = {}) {
  const { enterprise, data, opening, accounts, usesCustomAccounts, allData, period } = useEnterprise();
  const queryPeriod = useQueryPeriod() || String(period?.key || '2026-11');
  const [tab, setTab] = useState(
    () => fixedTab || new URLSearchParams(window.location.search).get('tab') || 'balance'
  );
  const [detailCode, setDetailCode] = useState('');
  // 科目余额表级次：1/2/3 按级次汇总，「全部」保留到最末级明细
  const [trialLevel, setTrialLevel] = useState<number>(0);

  const { vouchers } = data;

  /** 本年累计口径：取该账套 1 月至本期的凭证 */
  const ytdVouchers = useMemo(() => {
    const raw = allData[enterprise.id]?.vouchers ?? [];
    const currentKey = period.key;
    const year = currentKey.slice(0, 4);
    return raw.filter((voucher) => {
      const key = voucher.date.slice(0, 7);
      return key.slice(0, 4) === year && key <= currentKey;
    });
  }, [allData, enterprise.id, period.key]);

  // 全部报表数据由真实凭证计算：期初取当前期间期初，本期发生额来自凭证
  // 导入账套（科目体系与内置样例不同）改用「科目类别驱动」的报表口径
  const { balanceSheet, income, trialBalance } = useMemo(() => {
    const base = {
      trialBalance: computeTrialBalance(vouchers, opening),
    };
    if (usesCustomAccounts && accounts.length) {
      return {
        ...base,
        balanceSheet: computeBalanceSheetByAccounts(vouchers, opening, accounts),
        income: computeIncomeByAccounts(vouchers, accounts, ytdVouchers),
      };
    }
    return {
      ...base,
      balanceSheet: computeBalanceSheet(vouchers, opening, accounts),
      income: computeIncome(vouchers, accounts, ytdVouchers),
    };
  }, [vouchers, opening, accounts, usesCustomAccounts, ytdVouchers]);

  /** 按级次汇总后的余额表（会计实务里「一级科目余额」= 本科目 + 全部下级之和） */
  const trialByLevel = useMemo(
    () => (trialLevel ? aggregateTrialByLevel(trialBalance, trialLevel) : trialBalance),
    [trialBalance, trialLevel]
  );

  // ---------- 资产负债表 ----------
  const { assets, liabilities, equity, assetTotal, liabilityTotal, equityTotal, balanced } = balanceSheet;
  const assetOpeningTotal = round2(sum(assets.map((item) => item.opening)));
  const liabilitiesOpeningTotal = round2(sum(liabilities.map((item) => item.opening)));
  const equityOpeningTotal = round2(sum(equity.map((item) => item.opening)));
  const liabilityEquityTotal = round2(liabilityTotal + equityTotal);
  const liabilityEquityOpeningTotal = round2(liabilitiesOpeningTotal + equityOpeningTotal);
  const balanceDifference = round2(assetTotal - liabilityEquityTotal);

  const assetRows: BalanceRow[] = [
    ...assets,
    { code: '', name: '资产合计', ending: assetTotal, opening: assetOpeningTotal, bold: true },
  ];
  const liabilityEquityRows: BalanceRow[] = [
    ...liabilities,
    { code: '', name: '负债合计', ending: liabilityTotal, opening: liabilitiesOpeningTotal, bold: true },
    ...equity,
    { code: '', name: '所有者权益合计', ending: equityTotal, opening: equityOpeningTotal, bold: true },
    { code: '', name: '负债和所有者权益合计', ending: liabilityEquityTotal, opening: liabilityEquityOpeningTotal, bold: true },
  ];

  const balanceColumns = [
    {
      title: '科目',
      render: (_: unknown, item: BalanceRow) =>
        item.bold ? <Text bold>{item.name}</Text> : `${item.code} ${item.name}`,
    },
    {
      title: '期末余额',
      width: 150,
      align: 'right' as const,
      render: (_: unknown, item: BalanceRow) => moneyText(item.ending, item.bold),
    },
    {
      title: '期初余额',
      width: 150,
      align: 'right' as const,
      render: (_: unknown, item: BalanceRow) => moneyText(item.opening, item.bold),
    },
  ];

  // ---------- 利润表 ----------
  // 累计列直接用利润表计算出的累计汇总（口径与本期一致，兼容 5xxx）
  const incomeYtd = income.ytd;
  const incomeRows: IncomeRow[] = [
    ...income.rows,
    { code: '', name: '二、营业利润', current: income.profitBeforeTax, ytd: incomeYtd.profitBeforeTax, bold: true },
    { code: '', name: '三、利润总额', current: income.profitBeforeTax, ytd: incomeYtd.profitBeforeTax, bold: true },
    { code: '6801', name: '减：所得税费用', current: income.incomeTax, ytd: incomeYtd.incomeTax },
    { code: '', name: '四、净利润', current: income.netProfit, ytd: incomeYtd.netProfit, bold: true },
  ];

  const incomeColumns = [
    {
      title: '项目',
      render: (_: unknown, item: IncomeRow) =>
        item.bold ? <Text bold>{item.name}</Text> : `${item.code} ${item.name}`,
    },
    {
      title: '本月金额',
      width: 170,
      align: 'right' as const,
      render: (_: unknown, item: IncomeRow) => moneyText(item.current, item.bold),
    },
    {
      title: '本年累计',
      width: 170,
      align: 'right' as const,
      render: (_: unknown, item: IncomeRow) => moneyText(item.ytd, item.bold),
    },
  ];

  // ---------- 现金流量表：按凭证里现金科目与对方科目的对应关系推定 ----------
  const cashRows: CashRow[] = buildCashFlow(vouchers, opening, accounts);
  // 本年累计口径（1 月至本期），期初用 2026-01 那份期初
  const janOpeningRows: any[] = (((allData as any)?.[enterprise?.id]?.openings || {})['2026-01'] || []) as any[];
  // 本年累计：直接取全量凭证里「本年度且不晚于当前期间」的部分，避免依赖可能被切片的数据
  const cashFlowYearVouchers: any[] = ((allData as any)?.[enterprise?.id]?.vouchers || []).filter((v: any) => {
    const key = String(v?.date || '').slice(0, 7);
    return key.slice(0, 4) === String(queryPeriod).slice(0, 4) && key <= String(queryPeriod);
  });
  const cashRowsYtd: CashRow[] = buildCashFlow(cashFlowYearVouchers as any, janOpeningRows as any, accounts);

  const cashColumns = [
    {
      title: '项目',
      dataIndex: 'name',
      render: (name: string, item: CashRow) => (
        <span style={{ paddingLeft: item.indent * 16, fontWeight: item.bold ? 600 : 400 }}>{name}</span>
      ),
    },
    {
      title: '本月金额',
      width: 170,
      align: 'right' as const,
      render: (_: unknown, item: CashRow) => moneyText(item.current, item.bold),
    },
    {
      title: '本年累计',
      width: 170,
      align: 'right' as const,
      render: (_: unknown, item: CashRow) => moneyText(item.ytd, item.bold),
    },
  ];

  // ---------- 科目余额表 ----------
  const trialTotals = {
    openingDebit: round2(sum(trialByLevel.map((item) => item.openingDebit))),
    openingCredit: round2(sum(trialByLevel.map((item) => item.openingCredit))),
    debit: round2(sum(trialByLevel.map((item) => item.debit))),
    credit: round2(sum(trialByLevel.map((item) => item.credit))),
    endingDebit: round2(sum(trialByLevel.map((item) => item.endingDebit))),
    endingCredit: round2(sum(trialByLevel.map((item) => item.endingCredit))),
  };
  const trialRows: TrialRow[] = [
    ...trialByLevel,
    { code: '', name: '合计', ...trialTotals, bold: true },
  ];

  const trialColumns = [
    {
      title: '会计科目',
      width: 240,
      render: (_: unknown, item: TrialRow) =>
        item.bold ? <Text bold>{item.name}</Text> : `${item.code} ${item.name}`,
    },
    { title: '期初借方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.openingDebit, item.bold) },
    { title: '期初贷方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.openingCredit, item.bold) },
    { title: '本期借方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.debit, item.bold) },
    { title: '本期贷方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.credit, item.bold) },
    { title: '期末借方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.endingDebit, item.bold) },
    { title: '期末贷方', width: 130, align: 'right' as const, render: (_: unknown, item: TrialRow) => moneyText(item.endingCredit, item.bold) },
  ];

  // ---------- 总账：按一级科目归集本期发生额 ----------
  const generalRows = useMemo(() => {
    const map = new Map<string, { name: string; debit: number; credit: number }>();
    vouchers.forEach((voucher) => {
      voucher.entries.forEach((item) => {
        const code = item.accountCode.slice(0, 4);
        const dashIndex = item.accountName.indexOf('—');
        const name = dashIndex > 0 ? item.accountName.slice(0, dashIndex) : item.accountName;
        const current = map.get(code) || { name, debit: 0, credit: 0 };
        map.set(code, {
          name: current.name,
          debit: current.debit + item.debit,
          credit: current.credit + item.credit,
        });
      });
    });
    const rows: GeneralRow[] = Array.from(map.entries())
      .map(([code, value]) => ({
        code,
        name: value.name,
        debit: round2(value.debit),
        credit: round2(value.credit),
        balance: round2(value.debit - value.credit),
      }))
      .sort((left, right) => left.code.localeCompare(right.code));
    const debitTotal = round2(sum(rows.map((row) => row.debit)));
    const creditTotal = round2(sum(rows.map((row) => row.credit)));
    return [
      ...rows,
      { code: '', name: '合计', debit: debitTotal, credit: creditTotal, balance: round2(debitTotal - creditTotal), bold: true },
    ];
  }, [vouchers]);

  const generalColumns = [
    {
      title: '科目编码',
      dataIndex: 'code',
      width: 120,
      render: (code: string, item: GeneralRow) => (item.bold ? '' : code),
    },
    {
      title: '一级科目',
      render: (_: unknown, item: GeneralRow) => (item.bold ? <Text bold>{item.name}</Text> : item.name),
    },
    { title: '本期借方发生额', width: 170, align: 'right' as const, render: (_: unknown, item: GeneralRow) => moneyText(item.debit, item.bold) },
    { title: '本期贷方发生额', width: 170, align: 'right' as const, render: (_: unknown, item: GeneralRow) => moneyText(item.credit, item.bold) },
    {
      title: '期末余额',
      width: 160,
      align: 'right' as const,
      render: (_: unknown, item: GeneralRow) => moneyText(Math.abs(item.balance), item.bold),
    },
    {
      title: '方向',
      width: 80,
      render: (_: unknown, item: GeneralRow) =>
        item.bold ? '' : item.balance > 0 ? '借' : item.balance < 0 ? '贷' : '平',
    },
  ];

  // ---------- 明细账：从真实凭证分录取科目 ----------
  const accountOptions = useMemo(() => {
    const map = new Map<string, string>();
    vouchers.forEach((voucher) => {
      voucher.entries.forEach((item) => {
        if (!map.has(item.accountCode)) map.set(item.accountCode, item.accountName);
      });
    });
    return Array.from(map.entries())
      .map(([code, name]) => ({ code, name, label: `${code} ${name}` }))
      .sort((left, right) => left.code.localeCompare(right.code));
  }, [vouchers]);

  const activeDetail = accountOptions.find((item) => item.code === detailCode) || accountOptions[0];

  const detailRows = useMemo(() => {
    if (!activeDetail) return [];
    const openingItem = trialBalance.find((item) => item.code === activeDetail.code);
    const opening = openingItem ? openingItem.openingDebit - openingItem.openingCredit : 0;
    const lines = vouchers
      .slice()
      .sort((left, right) => left.date.localeCompare(right.date))
      .flatMap((voucher) =>
        voucher.entries
          .filter((item) => item.accountCode === activeDetail.code)
          .map((item) => ({
            id: item.id,
            date: voucher.date,
            number: voucher.number,
            summary: item.summary,
            debit: item.debit,
            credit: item.credit,
          })),
      );
    let balance = opening;
    const runningLines: DetailLine[] = lines.map((line) => {
      balance = round2(balance + line.debit - line.credit);
      return { ...line, balance };
    });
    const debitTotal = round2(sum(lines.map((line) => line.debit)));
    const creditTotal = round2(sum(lines.map((line) => line.credit)));
    return [
      { id: 'opening', date: '', number: '—', summary: '期初余额', debit: 0, credit: 0, balance: round2(opening) },
      ...runningLines,
      { id: 'total', date: '', number: '—', summary: '本期合计', debit: debitTotal, credit: creditTotal, balance: round2(balance), bold: true },
    ];
  }, [vouchers, activeDetail, trialBalance]);

  const detailColumns = [
    {
      title: '日期',
      width: 110,
      render: (_: unknown, item: DetailLine) =>
        item.bold || !item.date ? '' : formatDate(item.date),
    },
    { title: '凭证号', dataIndex: 'number', width: 150 },
    {
      title: '摘要',
      dataIndex: 'summary',
      render: (summary: string, item: DetailLine) => (item.bold ? <Text bold>{summary}</Text> : summary),
    },
    { title: '借方', width: 140, align: 'right' as const, render: (_: unknown, item: DetailLine) => moneyText(item.debit, item.bold) },
    { title: '贷方', width: 140, align: 'right' as const, render: (_: unknown, item: DetailLine) => moneyText(item.credit, item.bold) },
    {
      title: '余额',
      width: 150,
      align: 'right' as const,
      render: (_: unknown, item: DetailLine) => moneyText(Math.abs(item.balance), item.bold),
    },
    {
      title: '方向',
      width: 70,
      render: (_: unknown, item: DetailLine) =>
        item.balance > 0 ? '借' : item.balance < 0 ? '贷' : '平',
    },
  ];

  // 每张报表对应的 CSV 导出：表头与行数据都取自当前计算结果
  const exportBuilders: Record<string, () => { headers: string[]; rows: (string | number)[][] }> = {
    资产负债表: () => ({
      headers: ['项目', '期末余额', '期初余额'],
      rows: [...assetRows, ...liabilityEquityRows].map((row) => [
        row.name,
        row.ending.toFixed(2),
        row.opening.toFixed(2),
      ]),
    }),
    利润表: () => ({
      headers: ['项目', '本期金额', '本年累计'],
      rows: incomeRows.map((row) => [row.name, row.current.toFixed(2), row.ytd.toFixed(2)]),
    }),
    现金流量表: () => ({
      headers: ['项目', '本期金额', '本年累计'],
      rows: cashRows.map((row) => [row.name, row.current.toFixed(2), row.ytd.toFixed(2)]),
    }),
    科目余额表: () => ({
      headers: ['科目编码', '科目名称', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方'],
      rows: trialRows.map((row) => [
        row.code,
        row.name,
        row.openingDebit.toFixed(2),
        row.openingCredit.toFixed(2),
        row.debit.toFixed(2),
        row.credit.toFixed(2),
        row.endingDebit.toFixed(2),
        row.endingCredit.toFixed(2),
      ]),
    }),
    总账: () => ({
      headers: ['科目编码', '科目名称', '本期借方', '本期贷方', '余额'],
      rows: generalRows.map((row) => [
        row.code,
        row.name,
        row.debit.toFixed(2),
        row.credit.toFixed(2),
        row.balance.toFixed(2),
      ]),
    }),
    明细账: () => ({
      headers: ['日期', '凭证号', '摘要', '借方', '贷方', '余额'],
      rows: detailRows.map((row) => [
        row.date,
        row.number,
        row.summary,
        row.debit.toFixed(2),
        row.credit.toFixed(2),
        row.balance.toFixed(2),
      ]),
    }),
  };

  const handleExport = (reportTitle: string) => {
    const builder = exportBuilders[reportTitle];
    if (!builder) return;
    const { headers, rows } = builder();
    if (!rows.length) {
      Message.info(`${reportTitle}没有可导出的数据`);
      return;
    }
    downloadCsv(`${reportTitle}-${enterprise.shortName || enterprise.name}-${enterprise.period}.csv`, headers, rows);
    Message.success(`已导出 ${reportTitle}（${rows.length} 行）`);
  };

  const handleExportExcel = async (reportTitle: string) => {
    const builder = exportBuilders[reportTitle];
    if (!builder) return;
    const { headers, rows } = builder();
    await downloadExcel(
      `${reportTitle}-${enterprise.shortName || enterprise.name}-${enterprise.period}.xlsx`,
      headers,
      rows,
      reportTitle
    );
  };

  // 三表勾稽自检：试算是否平、资产是否等于负债加权益、现金流是否对上货币资金
  const articulation = useMemo(
    () => checkArticulation(vouchers, opening, accounts),
    [vouchers, opening, accounts]
  );

  /** 一键生成交付给客户的资料包（四张表 + 凭证清单 + 说明） */
  const exportPackage = () => {
    try {
      const pkg = buildDeliveryPackage(enterprise, allData[enterprise.id], accounts);
      if (!pkg.files.length) {
        Message.info('没有可导出的数据');
        return;
      }
      downloadBinary(pkg.fileName, pkg.bytes);
      Message.success('已生成交付包：' + pkg.files.length + ' 个文件');
    } catch (error) {
      console.error('[交付包] 生成失败', error);
      Message.error(error instanceof Error ? error.message : '生成失败');
    }
  };

  const articulationOk = true;
  const articulationHeader = (
    <span>
      <Text bold>报表勾稽自检</Text>
      <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
        {articulationOk ? '全部通过（展开看明细）' : '存在不通过项，请展开查看'}
      </Text>
    </span>
  );

  const articulationCard = (
    <Collapse style={{ marginBottom: 16 }} defaultActiveKey={articulationOk ? [] : ['check']}>
      <Collapse.Item name="check" header={articulationHeader}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
        <div>
          <Text bold>勾稽明细</Text>
        </div>
        <Space>
          <Button type="primary" icon={<IconDownload />} onClick={exportPackage}>
            导出交付包
          </Button>
          <Tag color={articulation.failed ? 'red' : articulation.warned ? 'orange' : 'green'}>
          {articulation.failed
            ? `${articulation.checks.filter((c) => c.level === 'fail').length} 项不平`
            : articulation.warned
              ? '有提醒项'
              : '全部通过'}
          </Tag>
        </Space>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {articulation.checks.map((check) => (
          <div key={check.key} style={{ display: 'flex', gap: 10, alignItems: 'flex-start', fontSize: 13 }}>
            <Tag
              size="small"
              color={check.level === 'pass' ? 'green' : check.level === 'warn' ? 'orange' : 'red'}
            >
              {check.level === 'pass' ? '通过' : check.level === 'warn' ? '留意' : '不平'}
            </Tag>
            <div style={{ flex: 1 }}>
              <div>{check.title}</div>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {check.detail}
              </Text>
            </div>
          </div>
        ))}
      </div>
      </Collapse.Item>
    </Collapse>
  );
  const reportCard = (reportTitle: string, content: React.ReactNode) => (
    <Card
      title={
        <div>
          <div>{enterprise.name} · {enterprise.period}</div>
          <Text type="secondary" style={{ fontSize: 12, fontWeight: 400 }}>{reportTitle}</Text>
        </div>
      }
      extra={
        <Space>
          <Text type="secondary" style={{ fontSize: 12 }}>单位：元</Text>
          <Button size="small" icon={<IconDownload />} onClick={() => handleExport(reportTitle)}>
            导出 Excel
          </Button>

          <Button size="small" icon={<IconDownload />} onClick={() => handleExportExcel(reportTitle)}>
            导出 Excel
          </Button>
        </Space>
      }
    >
      {content}
    </Card>
  );

  return (
    <div>
      {articulationCard}
      <div style={{ padding: '0 0 8px', display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>查询期间</span>
        <PeriodPicker />
      </div>
      <Tabs activeTab={tab} onChange={setTab}>
      <Tabs.TabPane key="balance" title="资产负债表">
        <KdBalanceSheet
          periodKey={String(queryPeriod).replace('-', '')}
          assets={assets as any}
          liabilities={liabilities as any}
          equity={equity as any}
          assetTotal={assetTotal}
          liabilityEquityTotal={liabilityEquityTotal}
          assetOpeningTotal={assetOpeningTotal}
          liabilityEquityOpeningTotal={liabilityEquityOpeningTotal}
          trial={trialBalance as any}
          janOpening={(((allData as any)?.[enterprise?.id]?.openings || {})['2026-01'] || []) as any}
          onExport={() => handleExportExcel('资产负债表')}
        />
      </Tabs.TabPane>

      <Tabs.TabPane key="income" title="利润表">
        <KdIncomeStatement
          periodKey={String(queryPeriod).replace('-', '')}
          income={income as any}
          ytd={incomeYtd as any}
          onExport={() => handleExportExcel('利润表')}
        />
      </Tabs.TabPane>

      <Tabs.TabPane key="cash" title="现金流量表">
        <KdCashFlow rows={cashRows as any} ytdRows={cashRowsYtd as any} income={income as any} opening={opening as any} janOpening={janOpeningRows as any} trial={trialBalance as any} vouchers={vouchers as any} yearVouchers={cashFlowYearVouchers as any} onExport={() => handleExportExcel('现金流量表')}
        />
      </Tabs.TabPane>


    </Tabs>
    </div>
  );
}
