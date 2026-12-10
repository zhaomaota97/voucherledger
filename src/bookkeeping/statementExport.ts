import { computeBalanceSheet, computeIncome, computeTrialBalance } from './statements';
import { buildCashFlow } from './cashflow';
import { resolveOpening } from './opening';
import { parsePeriod, slicePeriod } from './period';
import type { Enterprise } from './types';
import type { DataSet } from './storage';

export interface StatementExport {
  key: string;
  title: string;
  headers: string[];
  rows: (string | number)[][];
}

const money = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : '');

/**
 * 把所有客户的四张表各汇总成一张 CSV 的数据（带「客户」列）。
 * 资产负债表、利润表、现金流量表、科目余额表；
 * 每张表都按客户自己的当前期间取数，期初按期间解析。
 */
export function buildAllStatementExports(
  enterprises: Enterprise[],
  allData: Record<string, DataSet>
): StatementExport[] {
  const balanceRows: (string | number)[][] = [];
  const incomeRows: (string | number)[][] = [];
  const cashRows: (string | number)[][] = [];
  const trialRows: (string | number)[][] = [];

  enterprises.forEach((enterprise) => {
    const raw = allData[enterprise.id] ?? { invoices: [], vouchers: [] };
    const key = parsePeriod(enterprise.period).key;
    const view = slicePeriod(raw, key);
    const opening = resolveOpening(raw, key);
    const name = enterprise.name;

    // 资产负债表：资产 / 负债 / 权益依次列出
    const sheet = computeBalanceSheet(view.vouchers, opening, raw.accounts);
    [...sheet.assets, ...sheet.liabilities, ...sheet.equity].forEach((row) => {
      balanceRows.push([name, row.code, row.name, money(row.ending), money(row.opening)]);
    });
    balanceRows.push([name, '', '资产合计', money(sheet.assetTotal), money(sheet.assets.reduce((sum, row) => sum + row.opening, 0))]);
    balanceRows.push([
      name,
      '',
      '负债和所有者权益合计',
      money(sheet.liabilityTotal + sheet.equityTotal),
      money(sheet.liabilities.reduce((sum, row) => sum + row.opening, 0) + sheet.equity.reduce((sum, row) => sum + row.opening, 0)),
    ]);

    // 利润表
    const income = computeIncome(view.vouchers, raw.accounts);
    income.rows.forEach((row) => {
      incomeRows.push([name, row.code, row.name, money(row.current), money(row.ytd)]);
    });
    incomeRows.push([name, '', '利润总额', money(income.profitBeforeTax), money(income.profitBeforeTax)]);
    incomeRows.push([name, '', '所得税费用', money(income.incomeTax), money(income.incomeTax)]);
    incomeRows.push([name, '', '净利润', money(income.netProfit), money(income.netProfit)]);

    // 现金流量表
    buildCashFlow(view.vouchers, opening, raw.accounts).forEach((row) => {
      cashRows.push([name, row.name, money(row.current), money(row.ytd)]);
    });

    // 科目余额表
    computeTrialBalance(view.vouchers, opening).forEach((row) => {
      trialRows.push([
        name,
        row.code,
        row.name,
        money(row.openingDebit),
        money(row.openingCredit),
        money(row.debit),
        money(row.credit),
        money(row.endingDebit),
        money(row.endingCredit),
      ]);
    });
  });

  return [
    {
      key: 'balance',
      title: '资产负债表',
      headers: ['客户', '项目编码', '项目', '期末余额', '期初余额'],
      rows: balanceRows,
    },
    {
      key: 'income',
      title: '利润表',
      headers: ['客户', '项目编码', '项目', '本期金额', '本年累计'],
      rows: incomeRows,
    },
    {
      key: 'cash',
      title: '现金流量表',
      headers: ['客户', '项目', '本期金额', '本年累计'],
      rows: cashRows,
    },
    {
      key: 'trial',
      title: '科目余额表',
      headers: ['客户', '科目编码', '科目名称', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方'],
      rows: trialRows,
    },
  ];
}
