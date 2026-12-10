import readXlsxFile from 'read-excel-file/browser';
import { splitCsv, type Cell } from './invoiceRows';

/**
 * 读取表格文件（xlsx / csv）为二维单元格数组。
 *
 * read-excel-file 在不同工作簿结构下返回值有两种形态：
 * - 常规：`Cell[][]`（只含首个工作表）
 * - 多表/特殊结构：`[{ sheet: 'Sheet1', data: Cell[][] }, ...]`
 * 这里统一成二维数组，避免调用方拿到对象去 `.map` 而崩溃。
 */
export function normalizeTableRows(raw: unknown): Cell[][] {
  if (!Array.isArray(raw)) return [];

  // 形态二：数组元素是 { sheet, data }
  const first = raw[0];
  if (first && !Array.isArray(first) && typeof first === 'object' && Array.isArray((first as { data?: unknown }).data)) {
    const sheets = raw as { sheet?: string; data: Cell[][] }[];
    // 优先取有内容的第一个工作表
    const usable = sheets.find((item) => Array.isArray(item.data) && item.data.some((row) => Array.isArray(row) && row.some((cell) => cell !== null && cell !== undefined && String(cell).trim() !== '')));
    return (usable || sheets[0]).data || [];
  }

  return raw as Cell[][];
}

/** 读取用户选择的 Excel / CSV 文件为二维数组 */
export async function readTableFile(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return splitCsv(await file.text());
  const raw = await readXlsxFile(file);
  return normalizeTableRows(raw);
}
