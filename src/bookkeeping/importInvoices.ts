import type { Invoice } from './types';
import { parseInvoiceRows, type Row } from './invoiceRows';
import { readTableFile } from './readTable';

export { parseInvoiceRows, splitCsv } from './invoiceRows';

/**
 * 读取发票文件（.xlsx / .csv）并解析成发票。
 * 解析逻辑在 invoiceRows.ts 里，这里只负责「把文件变成行」。
 */
export const parseInvoiceFile = async (file: File, companyName: string): Promise<Invoice[]> => {
  const rows = (await readTableFile(file)) as Row[];
  return parseInvoiceRows(rows, companyName);
};
