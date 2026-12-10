import { toChineseAmount } from './amount';
import type { Enterprise, Voucher } from './types';

/** 凭证装订封面上的信息（纯计算，便于测试与复用） */
export interface BindingCoverInfo {
  unitName: string;
  period: string;
  /** 日期范围，如 2026-10-01 至 2026-10-31 */
  dateRange: string;
  /** 凭证号范围 */
  numberRange: string;
  /** 本册张数 */
  count: number;
  /** 册数与册号文案 */
  volumeText: string;
  /** 借方合计 */
  totalDebit: number;
  /** 借方合计大写 */
  totalDebitChinese: string;
  /** 附件（影像）张数 */
  attachmentCount: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * 汇总一册凭证的封面信息。
 * 凭证为空时给出占位文案，不会抛错（打印前可能刚好没有凭证）。
 */
export function buildBindingCover(
  enterprise: Enterprise,
  vouchers: Voucher[],
  options: { periodLabel?: string; volumeNo?: number; volumeTotal?: number } = {}
): BindingCoverInfo {
  const sortedByDate = [...vouchers].map((voucher) => voucher.date).sort();
  const firstDate = sortedByDate[0];
  const lastDate = sortedByDate[sortedByDate.length - 1];

  const totalDebit = round2(
    vouchers.reduce(
      (sum, voucher) => sum + voucher.entries.reduce((inner, entry) => inner + entry.debit, 0),
      0
    )
  );

  const attachmentCount = vouchers.reduce(
    (sum, voucher) => sum + (voucher.attachments ? voucher.attachments.length : 0),
    0
  );

  return {
    unitName: enterprise.name,
    period: options.periodLabel || enterprise.period,
    dateRange: firstDate ? `${firstDate} 至 ${lastDate}` : '—',
    numberRange: (() => {
      const numbers = vouchers.map((voucher) => voucher.number).sort();
      if (!numbers.length) return '—';
      const first = numbers[0];
      const last = numbers[numbers.length - 1];
      return first === last ? first : `${first} 至 ${last}`;
    })(),
    count: vouchers.length,
    volumeText: `第 ${options.volumeNo ?? 1} 册，共 ${options.volumeTotal ?? 1} 册`,
    totalDebit,
    totalDebitChinese: totalDebit ? toChineseAmount(totalDebit) : '零元整',
    attachmentCount,
  };
}
