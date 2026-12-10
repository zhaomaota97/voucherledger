import type { Invoice, InvoiceDirection, InvoiceStatus } from './types';
import { inferInvoiceTemplate } from './utils';

export type Cell = string | number | boolean | Date | null | undefined;
export type Row = Cell[];

const round2 = (value: number) => Math.round(value * 100) / 100;

/** 各省导出的列名差异较大，这里按别名匹配 */
const aliases = {
  number: ['发票号码', '发票号', '发票编号', '蓝字发票号码', '数电发票号码'],
  code: ['发票代码'],
  date: ['开票日期', '发票日期', '日期'],
  type: ['发票类型', '票种', '发票种类'],
  direction: ['发票方向', '进销项', '购销方'],
  seller: ['销方名称', '销售方名称', '销方', '开票方', '销售方'],
  buyer: ['购方名称', '购买方名称', '购方', '受票方', '购买方'],
  description: ['项目名称', '货物或应税劳务名称', '货物或应税劳务、服务名称', '服务名称', '商品名称'],
  amount: ['金额', '不含税金额', '金额（不含税）'],
  tax: ['税额', '增值税税额'],
  total: ['价税合计', '含税金额', '价税合计（大写）'],
  taxRate: ['税率', '征收率', '税率/征收率'],
};

export const normalize = (value: Cell) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[：:]/g, '');

/**
 * 按别名取单元格。
 *
 * 现实中的导出文件常有「同名但整列为空」的情况：
 * 例如数电发票的「发票号码」列存在但全为空，真正的号码在「数电发票号码」。
 * 所以先按列名匹配出一组候选列，再取**第一个本行有值的**，最后才退化到第一列。
 */
const pick = (row: Row, headers: string[], keys: string[]) => {
  const isEmpty = (value: Cell) =>
    value === null || value === undefined || String(value).trim() === '';

  const exact: number[] = [];
  keys.forEach((key) => {
    const index = headers.findIndex((header) => header === normalize(key));
    if (index >= 0) exact.push(index);
  });
  const fuzzy: number[] = [];
  keys.forEach((key) => {
    const index = headers.findIndex((header) => header.includes(normalize(key)));
    if (index >= 0) fuzzy.push(index);
  });

  const candidates = [...exact, ...fuzzy.filter((index) => !exact.includes(index))];
  if (!candidates.length) return { index: -1, value: undefined };

  const filled = candidates.find((index) => !isEmpty(row[index]));
  const index = filled === undefined ? candidates[0] : filled;
  return { index, value: row[index] };
};

/** '1,234.56' / '¥1234.56' / '1234.56元' → 1234.56 */
export const numberValue = (value: Cell) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value ?? '')
    .replace(/[￥¥,\s]/g, '')
    .replace(/元$/, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
};

/** '13%' / '0.13' / '13' / '免税' → 0.13 / 0 */
export const rateValue = (value: Cell) => {
  if (typeof value === 'number') return value > 1 ? value / 100 : value;
  const text = String(value ?? '').replace('%', '').trim();
  if (!text || text === '免税' || text === '不征税' || text === '***') return 0;
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return 0;
  return parsed > 1 ? parsed / 100 : parsed;
};

/** 支持 Excel 日期对象、2026-11-30、2026/11/30、2026年11月30日、20261130 */
export const dateValue = (value: Cell, fallback = '2026-11-30') => {
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const text = String(value ?? '').trim();
  const compact = text.replace(/[年月/.]/g, '-').replace(/日/g, '');
  if (/^\d{8}$/.test(compact)) {
    return `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`;
  }
  const match = compact.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (match) return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
  return fallback;
};

/** 极简 CSV 解析：支持引号、逗号转义、CRLF */
export const splitCsv = (text: string): string[][] => {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    const next = text[index + 1];
    if (char === '"' && quoted && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (char === ',' && !quoted) {
      row.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && next === '\n') index += 1;
      row.push(cell);
      if (row.some((item) => item.trim())) rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += char;
    }
  }
  row.push(cell);
  if (row.some((item) => item.trim())) rows.push(row);
  return rows;
};

const SUMMARY_WORDS = /^(合计|小计|总计|价税合计|共计|本页合计)/;

/**
 * 纯函数：把表格行解析成发票。
 * - 同一个发票号的多行会合并成一张发票（发票头 + 明细行）
 * - 合计行、空行、无发票号的行会被跳过
 * - 金额/税率可以带千分位、货币符号、百分号
 */
export function parseInvoiceRows(rows: Cell[][], companyName: string): Invoice[] {
  if (!rows.length) throw new Error('文件里没有可读取的数据');

  const headerIndex = rows.findIndex((row) =>
    row.some((cell) => /发票号|发票号码|发票代码/.test(normalize(cell)))
  );
  if (headerIndex < 0) {
    throw new Error('没有找到发票号列。请确认文件包含「发票号码 / 发票号」列。');
  }

  const headers = rows[headerIndex].map(normalize);
  const companyKeyword = companyName.slice(0, 4);
  const grouped = new Map<string, Invoice>();

  /**
   * 判断这张票是销项还是进项。
   *
   * 只看「销方是否包含本公司关键字」会误判：同一地区很多公司名都以「沈阳市于」开头。
   * 所以先看购方/销方谁**完整包含本公司名称**，再退化到关键字命中次数，
   * 最后才用「方向」列或默认进项。
   */
  const directionOf = (seller: string, buyer: string, directionText: string): InvoiceDirection => {
    const fullName = companyName.trim();
    const byBuyer = fullName.length > 4 && buyer.includes(fullName);
    const bySeller = fullName.length > 4 && seller.includes(fullName);
    if (byBuyer && !bySeller) return 'input';
    if (bySeller && !byBuyer) return 'output';

    const buyerHit = companyKeyword ? buyer.split(companyKeyword).length - 1 : 0;
    const sellerHit = companyKeyword ? seller.split(companyKeyword).length - 1 : 0;
    if (buyerHit > sellerHit) return 'input';
    if (sellerHit > buyerHit) return 'output';

    if (/销项|销售/.test(directionText)) return 'output';
    if (/进项|采购/.test(directionText)) return 'input';
    return 'input';
  };

  rows.slice(headerIndex + 1).forEach((row, rowIndex) => {
    const numberCell = pick(row, headers, aliases.number).value;
    const number = String(numberCell ?? '').replace(/\s/g, '');
    if (!number || SUMMARY_WORDS.test(number)) return;
    if (!/\d/.test(number)) return;

    const description = String(pick(row, headers, aliases.description).value ?? '未命名项目');
    const seller = String(pick(row, headers, aliases.seller).value ?? '');
    const buyer = String(pick(row, headers, aliases.buyer).value ?? '');
    const directionText = String(pick(row, headers, aliases.direction).value ?? '');
    const direction: InvoiceDirection = directionOf(seller, buyer, directionText);
    const counterparty = direction === 'output' ? buyer || '未知购方' : seller || '未知销方';

    const amount = numberValue(pick(row, headers, aliases.amount).value);
    const tax = numberValue(pick(row, headers, aliases.tax).value);
    const totalRaw = numberValue(pick(row, headers, aliases.total).value);
    const total = totalRaw || amount + tax;
    const finalAmount = amount || Math.max(total - tax, 0);
    const rate =
      rateValue(pick(row, headers, aliases.taxRate).value) ||
      (finalAmount ? tax / finalAmount : 0);
    const type = String(pick(row, headers, aliases.type).value ?? '电子发票');
    const templateName = inferInvoiceTemplate(direction, description);
    const status: InvoiceStatus = templateName.startsWith('待确认') ? 'needs_review' : 'pending';

    const existing = grouped.get(number);
    if (existing) {
      existing.lines.push({
        id: `${existing.id}-${rowIndex}`,
        description,
        amount: finalAmount,
        tax,
        total,
        taxRate: rate,
      });
      existing.amount = round2(existing.amount + finalAmount);
      existing.tax = round2(existing.tax + tax);
      existing.total = round2(existing.total + total);
      return;
    }

    const id = `import-${number}-${rowIndex}`;
    grouped.set(number, {
      id,
      number,
      date: dateValue(pick(row, headers, aliases.date).value),
      type,
      direction,
      counterparty,
      amount: finalAmount,
      tax,
      total,
      taxRate: rate,
      lines: [
        {
          id: `${id}-line`,
          description,
          amount: finalAmount,
          tax,
          total,
          taxRate: rate,
        },
      ],
      status,
      templateName,
    });
  });

  const invoices = Array.from(grouped.values());
  if (!invoices.length) throw new Error('已经找到表头，但没有读到有效发票行');
  return invoices;
}
