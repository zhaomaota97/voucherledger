import type { Invoice } from './types';
import { parseInvoiceRows } from './invoiceRows';
import { unzipSync } from 'fflate';

/**
 * 电子发票原件导入（PDF / XML）
 *
 * 目标是让用户把从电子税务局下载的发票原件直接丢进来：
 * 解析出发票号码、日期、购销方、金额、税额、价税合计与项目名称，
 * 复用 Excel 导入的同一套发票解析（方向判断、模板推断、明细行）。
 * 原件文件本身由调用方保存，导入确认后挂到对应凭证上（形成「凭证+发票原件」组）。
 */

const numberPatterns = [
  /发票号码[：:\s]*([0-9]{8,20})/,
  /(?:数电)?票号[：:\s]*([0-9]{8,20})/,
  /(?:^|\s)([0-9]{20})(?=\s|$)/,
];

const datePatterns = [
  /开票日期[：:\s]*(\d{4})[年\-\/.](\d{1,2})[月\-\/.](\d{1,2})/,
  /(\d{4})[年\-\/.](\d{1,2})[月\-\/.](\d{1,2})日?/,
];

function firstMatch(text: string, patterns: RegExp[]): RegExpMatchArray | null {
  for (const p of patterns) {
    const m = text.match(p);
    if (m) return m;
  }
  return null;
}

function cutLabel(value: string): string {
  return String(value || '')
    .split(/货物或应税劳务|项目名称|规格型号|单位|数量|单价|金额|税率|税额|合\s*计|价税合计|备\s*注|收款人|复核|开票人/)[0]
    .replace(/[\s：:]+$/, '')
    .trim();
}

function normalizeDate(m: RegExpMatchArray | null): string {
  if (!m) return '';
  const mm = String(Number(m[2])).padStart(2, '0');
  const dd = String(Number(m[3])).padStart(2, '0');
  return `${m[1]}-${mm}-${dd}`;
}

function money(text: string): number {
  return Number(String(text).replace(/[¥￥,\s]/g, '')) || 0;
}

/** 从 PDF 文本层里抽取一张发票 */
function parseFromText(text: string): Record<string, string | number> | null {
  const flat = text.replace(/\r/g, '\n');
  const num = firstMatch(flat, numberPatterns);
  if (!num) return null;

  const date = normalizeDate(firstMatch(flat, datePatterns));

  const buyer =
    cutLabel(flat.match(/购\s*买\s*方[^名]{0,12}名\s*称[：:\s]*([^\n]{2,60})/)?.[1]?.trim() || '') ||
    flat.match(/名\s*称[：:\s]*([^\n]{2,60})/)?.[1]?.trim() ||
    '';
  const seller =
    cutLabel(flat.match(/销\s*售\s*方[^名]{0,12}名\s*称[：:\s]*([^\n]{2,60})/)?.[1]?.trim() || '') ||
    flat.match(/名\s*称[：:\s]*([^\n]{2,60})/g)?.slice(-1)?.[0]?.replace(/.*[：:]/, '').trim() ||
    '';

  const totalMatch =
    flat.match(/价税合计[^0-9¥￥]{0,40}[¥￥]?\s*([\d,]+\.\d{2})/) ||
    flat.match(/小写[^0-9¥￥]{0,10}[¥￥]?\s*([\d,]+\.\d{2})/);
  const total = totalMatch ? money(totalMatch[1]) : 0;

  const amountTax = flat.match(/合\s*计[^0-9¥￥]{0,20}[¥￥]?\s*([\d,]+\.\d{2})\s*[¥￥]?\s*([\d,]+\.\d{2})/);
  const amount = amountTax ? money(amountTax[1]) : 0;
  const tax = amountTax ? money(amountTax[2]) : 0;

  const descMatch =
    flat.match(/\*\s*([^\n*¥￥]{2,30})\s*\*/) || flat.match(/项目名称[：:\s]*([^\n]{2,40})/);
  const description = (descMatch ? (descMatch[1] || descMatch[0]) : '电子发票').replace(/[*：:\s]+/g, ' ').trim();

  return {
    number: num[1],
    date,
    seller,
    buyer,
    description: description || '电子发票',
    amount: amount || Math.max(total - tax, 0),
    tax,
    total: total || amount + tax,
  };
}

/** 解析数电票 XML（标签名在各地区版本略有差异，按别名匹配） */
function parseXml(text: string): Record<string, string | number> | null {
  if (typeof DOMParser === 'undefined') return null;
  let doc: Document;
  try {
    doc = new DOMParser().parseFromString(text, 'text/xml');
  } catch {
    return null;
  }
  if (doc.getElementsByTagName('parsererror').length) return null;

  const pick = (names: string[]): string => {
    for (const n of names) {
      const els = doc.getElementsByTagName(n);
      if (els.length) return (els[0].textContent || '').trim();
    }
    // 大小写无关兜底
    const all = doc.getElementsByTagName('*');
    for (const n of names) {
      for (let i = 0; i < all.length; i += 1) {
        if (all[i].tagName.toLowerCase() === n.toLowerCase()) {
          return (all[i].textContent || '').trim();
        }
      }
    }
    return '';
  };

  const number = pick(['InvoiceNo', 'InvoiceNumber', '发票号码', 'EInvoiceNumber']);
  if (!number) return null;

  const rawDate = pick(['IssueTime', 'InvoiceDate', '开票日期', 'IssueDate']);
  const dm = rawDate.match(/(\d{4})[年\-\/.](\d{1,2})[月\-\/.](\d{1,2})/);

  const amount = money(pick(['TotalAmWithoutTax', 'AmountWithoutTax', '合计金额', 'TotalAmount']));
  const tax = money(pick(['TotalTaxAm', 'TaxAmount', '合计税额', 'TotalTax']));
  const total = money(pick(['TotalTax-includedAmount', 'TotalTaxIncludedAmount', '价税合计', 'TotalAmountWithTax']));
  const description = pick(['ItemName', 'GoodsName', '货物或应税劳务名称', '项目名称']) || '电子发票';

  return {
    number,
    date: dm ? `${dm[1]}-${String(Number(dm[2])).padStart(2, '0')}-${String(Number(dm[3])).padStart(2, '0')}` : '',
    seller: pick(['SellerName', '销售方名称', 'Seller']),
    buyer: pick(['BuyerName', '购买方名称', 'Buyer']),
    description,
    amount: amount || Math.max(total - tax, 0),
    tax,
    total: total || amount + tax,
  };
}

async function extractPdfText(file: File): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.js?url');
  (pdfjs as any).GlobalWorkerOptions.workerSrc = (worker as any).default;
  const data = await file.arrayBuffer();
  const doc = await (pdfjs as any).getDocument({ data }).promise;
  let text = '';
  for (let i = 1; i <= doc.numPages; i += 1) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    text += content.items.map((it: any) => it.str).join('\n') + '\n';
  }
  return text;
}

const decoder = new TextDecoder('utf-8');

/** 从 OFD（本质是 zip）里抽取可读文本，再按 PDF 同一套正则取发票要素 */
function parseOfd(bytes: Uint8Array): Record<string, string | number> | null {
  let entries: Record<string, Uint8Array>;
  try {
    entries = unzipSync(bytes);
  } catch {
    return null;
  }
  const texts: string[] = [];
  Object.entries(entries).forEach(([name, data]) => {
    if (!/\.xml$/i.test(name)) return;
    try {
      texts.push(decoder.decode(data));
    } catch {
      /* 忽略非文本条目 */
    }
  });
  if (!texts.length) return null;
  const raw = texts.join('\n');
  // 先把 XML 标签剥离成纯文本，标签之间的文字正是票面元素
  const plain = raw.replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  return parseFromText(plain);
}

/** 解析单个电子发票原件（PDF / OFD / XML） */
export async function parseEInvoiceFile(file: File): Promise<Record<string, string | number> | null> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) return parseFromText(await extractPdfText(file));
  if (lower.endsWith('.ofd')) return parseOfd(new Uint8Array(await file.arrayBuffer()));
  if (lower.endsWith('.xml')) return parseXml(await file.text());
  return null;
}

export interface ParsedEInvoice {
  invoice: Invoice;
  file: File;
}

/** 解析一批电子发票原件（PDF / XML），返回发票 + 原件文件 */
export async function parseEInvoiceFiles(
  files: File[],
  companyName: string
): Promise<ParsedEInvoice[]> {
  const results: ParsedEInvoice[] = [];
  const errors: string[] = [];

  const parseSingle = async (file: File): Promise<ParsedEInvoice | null> => {
    const lower = file.name.toLowerCase();
    let row: Record<string, string | number> | null = null;
    if (lower.endsWith('.pdf')) row = parseFromText(await extractPdfText(file));
    else if (lower.endsWith('.ofd')) row = parseOfd(new Uint8Array(await file.arrayBuffer()));
    else if (lower.endsWith('.xml')) row = parseXml(await file.text());
    else return null;
    if (!row) return null;
    const rows = [
      ['发票号码', '开票日期', '销方名称', '购方名称', '项目名称', '金额', '税额', '价税合计'],
      [row.number, row.date, row.seller, row.buyer, row.description, row.amount, row.tax, row.total],
    ];
    const parsed = parseInvoiceRows(rows as any, companyName);
    return parsed.length ? { invoice: parsed[0], file } : null;
  };

  /** 一个 zip：清单（xlsx/csv）+ 影像（pdf/ofd/xml） */
  const parseZip = async (file: File) => {
    let entries: Record<string, Uint8Array>;
    try {
      entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    } catch {
      errors.push(`${file.name}：不是有效的 zip 包`);
      return;
    }
    const tableInvoices: any[] = [];
    const originals: ParsedEInvoice[] = [];

    for (const [name, data] of Object.entries(entries)) {
      if (name.endsWith('/')) continue;
      const base = name.split('/').pop() || name;
      if (base.startsWith('.') || base.startsWith('__MACOSX')) continue;
      const lower = base.toLowerCase();
      const blobFile = new File([data as any], base);

      try {
        if (lower.endsWith('.xlsx') || lower.endsWith('.csv') || lower.endsWith('.xls')) {
          const { parseInvoiceFile } = await import('./importInvoices');
          const invoices = await parseInvoiceFile(blobFile, companyName);
          tableInvoices.push(...invoices);
        } else if (lower.endsWith('.pdf') || lower.endsWith('.ofd') || lower.endsWith('.xml')) {
          const single = await parseSingle(blobFile);
          if (single) originals.push(single);
        }
      } catch (e) {
        errors.push(`${base}：${(e as Error).message}`);
      }
    }

    // 以清单为准（方向/模板更完整），影像按发票号挂回去
    const byNumber = new Map(originals.map((item) => [item.invoice.number, item]));
    const merged = new Map<string, ParsedEInvoice>();

    tableInvoices.forEach((invoice) => {
      const original = byNumber.get(invoice.number);
      merged.set(invoice.number, { invoice, file: (original?.file || file) as File });
    });
    originals.forEach((item) => {
      if (!merged.has(item.invoice.number)) merged.set(item.invoice.number, item);
    });
    Array.from(merged.values()).forEach((item) => results.push(item));
  };

  for (const file of files) {
    const lower = file.name.toLowerCase();
    try {
      if (lower.endsWith('.zip')) {
        await parseZip(file);
        continue;
      }
      const single = await parseSingle(file);
      if (single) {
        results.push(single);
      } else if (lower.endsWith('.ofd')) {
        errors.push(`${file.name}：没有识别出发票号码/金额（OFD 解析失败）`);
      } else {
        errors.push(`${file.name}：只支持 PDF / OFD / XML / ZIP`);
      }
    } catch (e) {
      errors.push(`${file.name}：${(e as Error).message}`);
    }
  }

  if (errors.length && !results.length) {
    throw new Error(errors.join('；'));
  }
  (results as any).warnings = errors;
  return results;
}
