import type { Voucher } from './types';
import type { AccountRow } from './accounts';
import { createCustomVoucher } from './utils';

/** 工资表一行 */
export interface PayrollRow {
  id: string;
  name: string;
  base: number; // 基本工资
  bonus: number; // 奖金/绩效
  other: number; // 其他应发
  social: number; // 社保（个人）
  fund: number; // 公积金（个人）
  tax: number; // 个税
  note?: string;
}

export interface PayrollTotals {
  gross: number; // 应发合计
  social: number;
  fund: number;
  tax: number;
  net: number; // 实发合计
}

export const payrollEmptyRow = (): PayrollRow => ({
  id: `pr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  name: '',
  base: 0,
  bonus: 0,
  other: 0,
  social: 0,
  fund: 0,
  tax: 0,
});

export function payrollGross(row: PayrollRow): number {
  return round2(row.base + row.bonus + row.other);
}

export function payrollNet(row: PayrollRow): number {
  return round2(payrollGross(row) - row.social - row.fund - row.tax);
}

export function payrollTotals(rows: PayrollRow[]): PayrollTotals {
  const totals = rows.reduce(
    (acc, row) => {
      acc.gross += payrollGross(row);
      acc.social += row.social;
      acc.fund += row.fund;
      acc.tax += row.tax;
      return acc;
    },
    { gross: 0, social: 0, fund: 0, tax: 0 }
  );
  return {
    gross: round2(totals.gross),
    social: round2(totals.social),
    fund: round2(totals.fund),
    tax: round2(totals.tax),
    net: round2(totals.gross - totals.social - totals.fund - totals.tax),
  };
}

function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** 按科目名/编码找一个可用科目，找不到时回退到给定编码 */
export function pickPayrollAccount(
  accounts: AccountRow[] | undefined,
  matcher: RegExp,
  fallback: { code: string; name: string }
): { code: string; name: string } {
  const list = accounts || [];
  const hit =
    list.find((account) => matcher.test(account.name)) ||
    list.find((account) => String(account.code).startsWith(fallback.code));
  return hit ? { code: String(hit.code), name: hit.name } : fallback;
}

export interface PayrollVoucherOptions {
  periodKey: string;
  accounts?: AccountRow[];
  vouchers: Voucher[];
  /** 计提时计入的费用科目（默认为「管理费用」） */
  expenseCode?: string;
}

/**
 * 计提工资凭证：
 * 借 管理费用—工资  （应发合计）
 *   贷 应付职工薪酬  （应发合计）
 */
export function buildPayrollAccrual(rows: PayrollRow[], options: PayrollVoucherOptions): Voucher | null {
  const totals = payrollTotals(rows);
  if (totals.gross <= 0) return null;

  const expense = options.expenseCode
    ? pickPayrollAccount(undefined, /$a/, { code: options.expenseCode, name: '管理费用' })
    : pickPayrollAccount(options.accounts, /管理费用/, { code: '5602', name: '管理费用' });
  const payable = pickPayrollAccount(options.accounts, /应付职工薪酬/, { code: '2211', name: '应付职工薪酬' });

  const date = `${options.periodKey}-30`;
  const voucher = createCustomVoucher(
    {
      date,
      summary: `计提${Number(options.periodKey.slice(5, 7))}月工资`,
      periodKey: options.periodKey,
      lines: [
        { accountCode: expense.code, debit: totals.gross, credit: 0, summary: '计提工资' },
        { accountCode: payable.code, debit: 0, credit: totals.gross, summary: '计提工资' },
      ],
    },
    options.vouchers,
    options.accounts
  );
  return { ...voucher, templateName: '工资计提' };
}

/**
 * 发放工资凭证：
 * 借 应付职工薪酬           （应发合计）
 *   贷 银行存款/库存现金     （实发合计）
 *   贷 应交税费—个人所得税   （个税）
 *   贷 其他应付款—社保/公积金（社保 + 公积金）
 */
export function buildPayrollPayment(rows: PayrollRow[], options: PayrollVoucherOptions): Voucher | null {
  const totals = payrollTotals(rows);
  if (totals.gross <= 0) return null;

  const payable = pickPayrollAccount(options.accounts, /应付职工薪酬/, { code: '2211', name: '应付职工薪酬' });
  const cash = pickPayrollAccount(options.accounts, /银行存款/, { code: '1002', name: '银行存款' });
  const tax = pickPayrollAccount(options.accounts, /应交税费/, { code: '2221', name: '应交税费' });
  const other = pickPayrollAccount(options.accounts, /其他应付款/, { code: '2241', name: '其他应付款' });

  const lines = [
    { accountCode: payable.code, debit: totals.gross, credit: 0, summary: '发放工资' },
  ];
  if (totals.net > 0) lines.push({ accountCode: cash.code, debit: 0, credit: totals.net, summary: '实发工资' });
  if (totals.tax > 0) lines.push({ accountCode: tax.code, debit: 0, credit: totals.tax, summary: '代扣个税' });
  if (totals.social + totals.fund > 0) {
    lines.push({
      accountCode: other.code,
      debit: 0,
      credit: round2(totals.social + totals.fund),
      summary: '代扣社保公积金',
    });
  }

  const date = `${options.periodKey}-30`;
  const voucher = createCustomVoucher(
    {
      date,
      summary: `发放${Number(options.periodKey.slice(5, 7))}月工资`,
      periodKey: options.periodKey,
      lines: lines as any,
    },
    options.vouchers,
    options.accounts
  );
  return { ...voucher, templateName: '工资发放' };
}
