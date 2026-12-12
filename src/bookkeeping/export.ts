import writeXlsxFile from 'write-excel-file';
import type { Enterprise, Voucher } from './types';

/** 把单元格转义成 CSV 安全格式 */
const escapeCell = (value: string | number | null | undefined): string => {
  const text = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
};

export function toCsv(headers: string[], rows: (string | number)[][]): string {
  return [headers, ...rows].map((row) => row.map(escapeCell).join(',')).join('\r\n');
}

/** 触发浏览器下载；CSV 加 BOM，Excel 打开不乱码 */
export function downloadText(
  filename: string,
  content: string,
  mime = 'text/csv;charset=utf-8',
  withBom = true
): void {
  const blob = new Blob([withBom ? `\uFEFF${content}` : content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function downloadCsv(filename: string, headers: string[], rows: (string | number)[][]): void {
  downloadText(filename, toCsv(headers, rows));
}

const SOURCE_TEXT: Record<Voucher['source'], string> = {
  invoice: '发票生成',
  manual: '口头记账',
  closing: '期末结转',
};

/** 凭证分录明细（一行一条分录），代账交付最常用的一种导出 */
export function buildVoucherEntriesCsv(vouchers: Voucher[]): {
  headers: string[];
  rows: (string | number)[][];
} {
  const headers = ['凭证号', '日期', '凭证摘要', '来源', '科目编码', '科目名称', '借方金额', '贷方金额'];
  const sorted = [...vouchers].sort((left, right) => left.number.localeCompare(right.number));
  const rows: (string | number)[][] = [];
  sorted.forEach((voucher) => {
    voucher.entries.forEach((entry) => {
      rows.push([
        voucher.number,
        voucher.date,
        voucher.summary,
        SOURCE_TEXT[voucher.source] || voucher.source,
        entry.accountCode,
        entry.accountName,
        entry.debit ? entry.debit.toFixed(2) : '',
        entry.credit ? entry.credit.toFixed(2) : '',
      ]);
    });
  });
  return { headers, rows };
}

/** 备份文件名：产品名 + 时间戳 */
export function backupFileName(extension: string): string {
  const now = new Date();
  const pad = (value: number) => String(value).padStart(2, '0');
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
  return `voucherledger-backup-${stamp}.${extension}`;
}

/** 所有客户的台账分录合并成一张表（带客户列），适合一次性交付或核对 */
export function buildAllLedgerCsv(
  enterprises: Enterprise[],
  allData: Record<string, { vouchers: Voucher[] }>
): { headers: string[]; rows: (string | number)[][] } {
  const headers = [
    '客户',
    '期间',
    '凭证号',
    '日期',
    '凭证摘要',
    '来源',
    '科目编码',
    '科目名称',
    '借方金额',
    '贷方金额',
  ];
  const rows: (string | number)[][] = [];

  enterprises.forEach((item) => {
    const vouchers = allData[item.id]?.vouchers ?? [];
    [...vouchers]
      .sort((left, right) => left.number.localeCompare(right.number))
      .forEach((voucher) => {
        voucher.entries.forEach((entry) => {
          rows.push([
            item.name,
            item.period,
            voucher.number,
            voucher.date,
            voucher.summary,
            SOURCE_TEXT[voucher.source] || voucher.source,
            entry.accountCode,
            entry.accountName,
            entry.debit ? entry.debit.toFixed(2) : '',
            entry.credit ? entry.credit.toFixed(2) : '',
          ]);
        });
      });
  });

  return { headers, rows };
}


/** 导出 xlsx（首行加粗，数字保持数值） */
export async function downloadExcel(
  filename: string,
  headers: string[],
  rows: (string | number)[][],
  sheetName = 'Sheet1'
): Promise<void> {
  const data: any[][] = [
    headers.map((title) => ({ value: title, fontWeight: 'bold' as const })),
    ...rows.map((row) =>
      row.map((cell) => {
        if (typeof cell === 'number' && Number.isFinite(cell)) return { value: cell, type: Number, align: 'right' as const };
        return { value: String(cell ?? '') };
      })
    ),
  ];
  await writeXlsxFile(data, { fileName: filename, sheet: sheetName });
}
