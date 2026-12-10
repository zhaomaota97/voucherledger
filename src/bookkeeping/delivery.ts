import { checkArticulation } from './articulation';
import type { AccountRow } from './accounts';
import { buildCashFlow } from './cashflow';
import { toCsv } from './export';
import type { OpeningRow } from './opening';
import { parsePeriod, slicePeriod } from './period';
import {
  aggregateTrialByLevel,
  computeBalanceSheetByAccounts,
  computeIncomeByAccounts,
  computeTrialBalance,
} from './statements';
import type { DataSet } from './storage';
import type { Enterprise, Voucher } from './types';
import { buildZip } from './zip';

const money = (value: number) => (Number.isFinite(value) ? value.toFixed(2) : '');

const SOURCE_TEXT: Record<Voucher['source'], string> = {
  invoice: '发票生成',
  manual: '口头记账',
  closing: '期末结转',
};

export interface DeliveryPackage {
  fileName: string;
  files: Array<{ name: string; content: string }>;
  bytes: Uint8Array;
}

/**
 * 生成交付给客户的资料包（ZIP）。
 *
 * 代账公司每月要把资料交给客户：库里放四张报表 + 凭证清单 + 一份说明，
 * 客户解压就能看，不用会计一张张导、一个个发。
 */
export function buildDeliveryPackage(
  enterprise: Enterprise,
  raw: DataSet | undefined,
  accounts: AccountRow[]
): DeliveryPackage {
  const key = parsePeriod(enterprise.period).key;
  const view = raw ? slicePeriod(raw, key) : { invoices: [], vouchers: [] };
  const opening: OpeningRow[] = raw?.openings?.[key] ?? [];
  const vouchers = view.vouchers;

  const sheet = computeBalanceSheetByAccounts(vouchers, opening, accounts);
  const ytdVouchers = (raw?.vouchers ?? []).filter((voucher) => {
    const voucherKey = voucher.date.slice(0, 7);
    return voucherKey.slice(0, 4) === key.slice(0, 4) && voucherKey <= key;
  });
  const income = computeIncomeByAccounts(vouchers, accounts, ytdVouchers);
  const cashRows = buildCashFlow(vouchers, opening, accounts);
  const trialRows = aggregateTrialByLevel(computeTrialBalance(vouchers, opening), 1);
  const articulation = checkArticulation(vouchers, opening, accounts);

  const files: Array<{ name: string; content: string }> = [];

  // 1. 资产负债表
  files.push({
    name: '01-资产负债表.csv',
    content: toCsv(
      ['类别', '科目编码', '科目名称', '期末余额', '期初余额'],
      [
        ...sheet.assets.map((row) => ['资产', row.code, row.name, money(row.ending), money(row.opening)]),
        ['资产', '', '资产合计', money(sheet.assetTotal), money(sheet.assets.reduce((sum, row) => sum + row.opening, 0))],
        ...sheet.liabilities.map((row) => ['负债', row.code, row.name, money(row.ending), money(row.opening)]),
        [
          '负债',
          '',
          '负债合计',
          money(sheet.liabilityTotal),
          money(sheet.liabilities.reduce((sum, row) => sum + row.opening, 0)),
        ],
        ...sheet.equity.map((row) => ['所有者权益', row.code, row.name, money(row.ending), money(row.opening)]),
        [
          '所有者权益',
          '',
          '所有者权益合计',
          money(sheet.equityTotal),
          money(sheet.equity.reduce((sum, row) => sum + row.opening, 0)),
        ],
      ]
    ),
  });

  // 2. 利润表
  files.push({
    name: '02-利润表.csv',
    content: toCsv(
      ['科目编码', '项目', '本期金额', '本年累计'],
      [
        ...income.rows.map((row) => [row.code, row.name, money(row.current), money(row.ytd)]),
        ['', '利润总额', money(income.profitBeforeTax), money(income.ytd.profitBeforeTax)],
        ['', '所得税费用', money(income.incomeTax), money(income.ytd.incomeTax)],
        ['', '净利润', money(income.netProfit), money(income.ytd.netProfit)],
      ]
    ),
  });

  // 3. 现金流量表
  files.push({
    name: '03-现金流量表.csv',
    content: toCsv(
      ['项目', '本期金额', '本年累计'],
      cashRows.map((row) => [row.name, money(row.current), money(row.ytd)])
    ),
  });

  // 4. 科目余额表
  files.push({
    name: '04-科目余额表.csv',
    content: toCsv(
      ['科目编码', '科目名称', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方'],
      trialRows.map((row) => [
        row.code,
        row.name,
        money(row.openingDebit),
        money(row.openingCredit),
        money(row.debit),
        money(row.credit),
        money(row.endingDebit),
        money(row.endingCredit),
      ])
    ),
  });

  // 5. 凭证清单
  files.push({
    name: '05-凭证清单.csv',
    content: toCsv(
      ['凭证号', '日期', '摘要', '来源', '科目编码', '科目名称', '借方金额', '贷方金额'],
      [...vouchers]
        .sort((left, right) => left.number.localeCompare(right.number))
        .flatMap((voucher) =>
          voucher.entries.map((entry) => [
            voucher.number,
            voucher.date,
            voucher.summary,
            SOURCE_TEXT[voucher.source] || voucher.source,
            entry.accountCode,
            entry.accountName,
            entry.debit ? money(entry.debit) : '',
            entry.credit ? money(entry.credit) : '',
          ])
        )
    ),
  });

  // 6. 说明
  const lines = [
    `交付资料：${enterprise.name}`,
    `会计期间：${enterprise.period}`,
    `会计准则：${enterprise.standard}`,
    `生成时间：${new Date().toLocaleString('zh-CN')}`,
    '',
    '包含文件：',
    '  01-资产负债表.csv    资产、负债、所有者权益的期末与期初余额',
    '  02-利润表.csv        本期金额与本年累计',
    '  03-现金流量表.csv    经营、投资、筹资三段',
    '  04-科目余额表.csv    全部科目的期初、本期发生、期末余额',
    '  05-凭证清单.csv      每张凭证的每条分录',
    '',
    `本期凭证：${vouchers.length} 张，共 ${vouchers.reduce((sum, voucher) => sum + voucher.entries.length, 0)} 条分录`,
    `本期发票：${view.invoices.length} 张`,
    `勾稽自检：${articulation.failed ? '存在不平项，请与会计确认' : articulation.warned ? '通过（有需留意项）' : '全部通过'}`,
    '',
    ...articulation.checks.map((check) => `  [${check.level === 'pass' ? '通过' : check.level === 'warn' ? '留意' : '不平'}] ${check.title}：${check.detail}`),
    '',
    '说明：本资料由账账包自动生成，CSV 可直接用 Excel 打开。',
  ];

  files.push({ name: '00-说明.txt', content: lines.join('\r\n') });

  const safeName = enterprise.shortName || enterprise.name.slice(0, 6);
  return {
    fileName: `${safeName}-${key}-财务资料.zip`,
    files,
    bytes: buildZip(files),
  };
}
