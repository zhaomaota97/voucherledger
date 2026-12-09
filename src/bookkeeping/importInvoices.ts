import readXlsxFile from 'read-excel-file/browser';
import type { Invoice, InvoiceDirection, InvoiceStatus } from './types';
import { inferInvoiceTemplate } from './utils';

type Cell = string | number | boolean | Date | null | undefined;
type Row = Cell[];

const aliases = {
  number: ['发票号码', '发票号', '发票编号', '蓝字发票号码'],
  code: ['发票代码'],
  date: ['开票日期', '发票日期', '日期'],
  type: ['发票类型', '票种', '发票种类'],
  direction: ['发票方向', '进销项', '购销方'],
  seller: ['销方名称', '销售方名称', '销方', '开票方'],
  buyer: ['购方名称', '购买方名称', '购方', '受票方'],
  description: ['项目名称', '货物或应税劳务名称', '货物或应税劳务、服务名称', '服务名称', '商品名称'],
  amount: ['金额', '不含税金额', '金额（不含税）'],
  tax: ['税额', '增值税税额'],
  total: ['价税合计', '含税金额', '价税合计（大写）'],
  taxRate: ['税率', '征收率', '税率/征收率'],
};

const normalize = (value: Cell) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/g, '')
    .replace(/[：:]/g, '');

const pick = (row: Row, headers: string[], keys: string[]) => {
  for (const key of keys) {
    const index = headers.findIndex((header) => header === normalize(key));
    if (index >= 0) return { index, value: row[index] };
  }
  for (const key of keys) {
    const index = headers.findIndex((header) => header.includes(normalize(key)));
    if (index >= 0) return { index, value: row[index] };
  }
  return { index: -1, value: undefined };
};

const numberValue = (value: Cell) => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const text = String(value ?? '')
    .replace(/[￥¥,\s]/g, '')
    .replace(/元$/, '');
  const parsed = Number(text);
  return Number.isFinite(parsed) ? parsed : 0;
};

const rateValue = (value: Cell) => {
  if (typeof value === 'number') return value > 1 ? value / 100 : value;
  const text = String(value ?? '').replace('%', '');
  const parsed = Number(text);
  if (!Number.isFinite(parsed)) return 0;
  return parsed > 1 ? parsed / 100 : parsed;
};

const dateValue = (value: Cell) => {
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
  return '2026-11-30';
};

const splitCsv = (text: string): string[][] => {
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

export const parseInvoiceFile = async (file: File, companyName: string): Promise<Invoice[]> => {
  const isCsv = file.name.toLowerCase().endsWith('.csv');
  const rows = isCsv
    ? splitCsv(await file.text())
    : ((await readXlsxFile(file)) as unknown as Row[]);

  if (!rows.length) throw new Error('文件里没有可读取的数据');

  const headerIndex = rows.findIndex((row) =>
    row.some((cell) => /发票号|发票号码|发票代码/.test(normalize(cell))),
  );
  if (headerIndex < 0) {
    throw new Error('没有找到发票号列。请确认文件包含“发票号码 / 发票号”列。');
  }

  const headers = rows[headerIndex].map(normalize);
  const grouped = new Map<string, Invoice>();

  rows.slice(headerIndex + 1).forEach((row, rowIndex) => {
    const numberCell = pick(row, headers, aliases.number).value;
    const number = String(numberCell ?? '').replace(/\s/g, '');
    if (!number || number === '合计' || number === '总计') return;

    const description = String(pick(row, headers, aliases.description).value ?? '未命名项目');
    const seller = String(pick(row, headers, aliases.seller).value ?? '未知销方');
    const buyer = String(pick(row, headers, aliases.buyer).value ?? '未知购方');
    const directionText = String(pick(row, headers, aliases.direction).value ?? '');
    const companyKeyword = companyName.slice(0, 4);
    const direction: InvoiceDirection = /销项|销售/.test(directionText)
      ? 'output'
      : /进项|采购/.test(directionText)
        ? 'input'
        : seller.includes(companyKeyword)
          ? 'output'
          : 'input';
    const counterparty = direction === 'output' ? buyer : seller;
    const amount = numberValue(pick(row, headers, aliases.amount).value);
    const tax = numberValue(pick(row, headers, aliases.tax).value);
    const totalRaw = numberValue(pick(row, headers, aliases.total).value);
    const total = totalRaw || amount + tax;
    const finalAmount = amount || Math.max(total - tax, 0);
    const rate = rateValue(pick(row, headers, aliases.taxRate).value) || (finalAmount ? tax / finalAmount : 0);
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
      existing.amount += finalAmount;
      existing.tax += tax;
      existing.total += total;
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
      lines: [{
        id: `${id}-line`,
        description,
        amount: finalAmount,
        tax,
        total,
        taxRate: rate,
      }],
      status,
      templateName,
    });
  });

  const invoices = Array.from(grouped.values());
  if (!invoices.length) throw new Error('已经找到表头，但没有读到有效发票行');
  return invoices;
};

const invoice = (
  number: string,
  date: string,
  direction: InvoiceDirection,
  counterparty: string,
  description: string,
  amount: number,
  tax: number,
  taxRate: number,
  type = '电子发票（增值税专用发票）',
): Invoice => ({
  id: `sample-${number}`,
  number,
  date,
  type,
  direction,
  counterparty,
  amount,
  tax,
  total: amount + tax,
  taxRate,
  status: 'pending',
  templateName: inferInvoiceTemplate(direction, description),
  lines: [{
    id: `sample-${number}-line`,
    description,
    amount,
    tax,
    total: amount + tax,
    taxRate,
  }],
});

export const createSampleImportInvoices = (): Invoice[] => [
  invoice('24330100000121034786', '2026-11-29', 'input', '杭州木白文化创意有限公司', '项目外包设计服务', 9800, 588, 0.06),
  invoice('24330100000121185520', '2026-11-30', 'input', '杭州城西物业服务有限公司', '办公场地物业管理费', 8600, 516, 0.06),
  invoice('24330100000121263047', '2026-11-30', 'output', '杭州未央家居有限公司', '品牌升级设计服务', 46000, 2760, 0.06),
];


