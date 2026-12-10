import type { AccountRow } from './accounts';
import type { OpeningRow } from './opening';
import type { Voucher } from './types';
import { buildCashFlow } from './cashflow';
import {
  aggregateTrialByLevel,
  computeBalanceSheetByAccounts,
  computeTrialBalance,
} from './statements';

const round2 = (value: number) => Math.round(value * 100) / 100;

export type ArticulationLevel = 'pass' | 'warn' | 'fail';

export interface ArticulationCheck {
  key: string;
  title: string;
  level: ArticulationLevel;
  /** 一句话结论 */
  detail: string;
  /** 参与计算的数值，便于会计核对 */
  figures?: Array<{ label: string; value: number }>;
}

export interface ArticulationReport {
  checks: ArticulationCheck[];
  /** 是否有失败项 */
  failed: boolean;
  /** 是否有需要留意但不算错的项 */
  warned: boolean;
}

const isCashCode = (code: string) => /^(1001|1002|1012)/.test(code);

/**
 * 三表勾稽自检。
 *
 * 会计拿到一张报表，第一件事是检查它自洽不自洽：
 * 试算平不平、资产等不等于负债加权益、现金流期末等不等于货币资金。
 * 这些检查平时靠人眼，这里固化成规则跑一遍。
 */
export function checkArticulation(
  vouchers: Voucher[],
  opening: OpeningRow[],
  accounts: AccountRow[]
): ArticulationReport {
  const checks: ArticulationCheck[] = [];

  // 1. 试算平衡：全部科目借方合计 = 贷方合计
  const trial = computeTrialBalance(vouchers, opening);
  const totalDebit = round2(trial.reduce((sum, row) => sum + row.endingDebit, 0));
  const totalCredit = round2(trial.reduce((sum, row) => sum + row.endingCredit, 0));
  const trialDiff = round2(totalDebit - totalCredit);
  checks.push({
    key: 'trial-balance',
    title: '试算平衡',
    level: Math.abs(trialDiff) < 0.005 ? 'pass' : 'fail',
    detail:
      Math.abs(trialDiff) < 0.005
        ? `借方合计与贷方合计均为 ${totalDebit.toFixed(2)}`
        : `借方合计 ${totalDebit.toFixed(2)}，贷方合计 ${totalCredit.toFixed(2)}，差 ${trialDiff.toFixed(2)}`,
    figures: [
      { label: '期末借方合计', value: totalDebit },
      { label: '期末贷方合计', value: totalCredit },
      { label: '差额', value: trialDiff },
    ],
  });

  // 2. 资产负债表平衡
  const sheet = computeBalanceSheetByAccounts(vouchers, opening, accounts);
  const rightSide = round2(sheet.liabilityTotal + sheet.equityTotal);
  const sheetDiff = round2(sheet.assetTotal - rightSide);
  const balanced = sheet.balanced || Math.abs(sheetDiff) < 0.005;
  checks.push({
    key: 'sheet-balanced',
    title: '资产 = 负债 + 所有者权益',
    level: balanced ? 'pass' : 'warn',
    detail: balanced
      ? `资产总计 ${sheet.assetTotal.toFixed(2)}，两端相等`
      : `资产 ${sheet.assetTotal.toFixed(2)}，负债和权益 ${rightSide.toFixed(2)}，差 ${sheetDiff.toFixed(2)}。` +
        `若本期尚未结转损益，这个差额应等于当期未结转的损益金额。`,
    figures: [
      { label: '资产总计', value: sheet.assetTotal },
      { label: '负债合计', value: sheet.liabilityTotal },
      { label: '所有者权益', value: sheet.equityTotal },
      { label: '差额', value: sheetDiff },
    ],
  });

  // 3. 现金流量表期末现金 = 资产负债表货币资金
  const cashRows = buildCashFlow(vouchers, opening, accounts);
  const cashEnding = round2(cashRows.length ? cashRows[cashRows.length - 1].current : 0);
  const cashAccounts = round2(
    aggregateTrialByLevel(trial, 1)
      .filter((row) => isCashCode(row.code))
      .reduce((sum, row) => sum + row.endingDebit - row.endingCredit, 0)
  );
  const cashDiff = round2(cashEnding - cashAccounts);
  checks.push({
    key: 'cashflow-cash',
    title: '现金流量表期末现金 = 货币资金',
    level: Math.abs(cashDiff) < 0.005 ? 'pass' : 'fail',
    detail:
      Math.abs(cashDiff) < 0.005
        ? `期末现金与货币资金均为 ${cashEnding.toFixed(2)}`
        : `现金流量表期末现金 ${cashEnding.toFixed(2)}，货币资金 ${cashAccounts.toFixed(2)}，差 ${cashDiff.toFixed(2)}`,
    figures: [
      { label: '现金流量表期末现金', value: cashEnding },
      { label: '货币资金', value: cashAccounts },
      { label: '差额', value: cashDiff },
    ],
  });

  // 4. 明细账借贷合计 = 凭证借贷合计
  const voucherDebit = round2(
    vouchers.reduce((sum, voucher) => sum + voucher.entries.reduce((inner, entry) => inner + entry.debit, 0), 0)
  );
  const voucherCredit = round2(
    vouchers.reduce(
      (sum, voucher) => sum + voucher.entries.reduce((inner, entry) => inner + entry.credit, 0),
      0
    )
  );
  checks.push({
    key: 'ledger-voucher',
    title: '凭证借贷总额平衡',
    level: Math.abs(voucherDebit - voucherCredit) < 0.005 ? 'pass' : 'fail',
    detail:
      Math.abs(voucherDebit - voucherCredit) < 0.005
        ? `${vouchers.length} 张凭证借方合计与贷方合计均为 ${voucherDebit.toFixed(2)}`
        : `借方 ${voucherDebit.toFixed(2)}，贷方 ${voucherCredit.toFixed(2)}，差 ${round2(voucherDebit - voucherCredit).toFixed(2)}`,
    figures: [
      { label: '借方合计', value: voucherDebit },
      { label: '贷方合计', value: voucherCredit },
    ],
  });

  return {
    checks,
    failed: checks.some((check) => check.level === 'fail'),
    warned: checks.some((check) => check.level === 'warn'),
  };
}
