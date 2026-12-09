import readXlsxFile from 'read-excel-file/browser';
import type { Invoice } from './types';
import { parseInvoiceRows, splitCsv, type Row } from './invoiceRows';

export { createSampleImportInvoices, parseInvoiceRows, splitCsv } from './invoiceRows';

/**
 * 读取发票文件（.xlsx / .csv）并解析成发票。
 * 解析逻辑在 invoiceRows.ts 里，这里只负责「把文件变成行」。
 */
export const parseInvoiceFile = async (file: File, companyName: string): Promise<Invoice[]> => {
  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const rows = isCsv
    ? splitCsv(await file.text())
    : ((await readXlsxFile(file)) as unknown as Row[]);

  return parseInvoiceRows(rows, companyName);
};
