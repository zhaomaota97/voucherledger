import type { Voucher } from './types';
import type { AccountRow } from './accounts';

/** 存货档案 */
export interface InventoryItem {
  code: string;
  name: string;
  unit: string;
  spec?: string;
}

/** 出入库单一行 */
export interface InventoryDocLine {
  itemCode: string;
  qty: number;
  /** 入库为单价；出库可留空，按加权平均计算 */
  price?: number;
  amount?: number;
}

export type InventoryDocKind = 'in' | 'out';

export interface InventoryDoc {
  id: string;
  kind: InventoryDocKind;
  date: string;
  number?: string;
  note?: string;
  lines: InventoryDocLine[];
}

export interface InventoryData {
  items: InventoryItem[];
  docs: InventoryDoc[];
}

export interface InventoryRow {
  item: InventoryItem;
  openQty: number;
  openAmount: number;
  inQty: number;
  inAmount: number;
  outQty: number;
  outAmount: number;
  closeQty: number;
  closeAmount: number;
  avgPrice: number;
}

export interface InventoryDetailRow {
  docId: string;
  date: string;
  kind: InventoryDocKind;
  number?: string;
  note?: string;
  itemCode: string;
  itemName: string;
  unit: string;
  inQty: number;
  inPrice: number;
  inAmount: number;
  outQty: number;
  outPrice: number;
  outAmount: number;
  balanceQty: number;
  balanceAmount: number;
}

export const emptyInventoryData = (): InventoryData => ({ items: [], docs: [] });

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
const round4 = (v: number) => Math.round((v + Number.EPSILON) * 10000) / 10000;

export function lineAmount(line: InventoryDocLine): number {
  if (line.amount !== undefined && line.amount !== null && Number(line.amount) !== 0) return round2(Number(line.amount));
  return round2((Number(line.qty) || 0) * (Number(line.price) || 0));
}

/** 按日期排序所有单据 */
function sortedDocs(docs: InventoryDoc[]): InventoryDoc[] {
  return [...docs].sort((a, b) => (a.date + (a.number || '')).localeCompare(b.date + (b.number || '')));
}

/**
 * 收发汇总：期初来自本期之前的单据，本期入库/出库按加权平均计价。
 */
export function computeInventory(
  data: InventoryData,
  periodKey: string
): InventoryRow[] {
  const docs = sortedDocs(data.docs);
  const state = new Map<string, { qty: number; amount: number }>();
  const rows = new Map<string, InventoryRow>();
  const itemOf = (code: string) => data.items.find((item) => item.code === code);

  data.items.forEach((item) => {
    rows.set(item.code, {
      item,
      openQty: 0,
      openAmount: 0,
      inQty: 0,
      inAmount: 0,
      outQty: 0,
      outAmount: 0,
      closeQty: 0,
      closeAmount: 0,
      avgPrice: 0,
    });
  });

  for (const doc of docs) {
    const docPeriod = doc.date.slice(0, 7);
    const isCurrent = docPeriod === periodKey;
    const before = docPeriod < periodKey;

    for (const line of doc.lines) {
      const code = line.itemCode;
      if (!code) continue;
      const item = itemOf(code);
      if (!item) continue;
      const row = rows.get(code)!;
      const balance = state.get(code) || { qty: 0, amount: 0 };
      const qty = Number(line.qty) || 0;

      if (doc.kind === 'in') {
        const amount = lineAmount(line);
        balance.qty = round4(balance.qty + qty);
        balance.amount = round2(balance.amount + amount);
        if (isCurrent) {
          row.inQty = round4(row.inQty + qty);
          row.inAmount = round2(row.inAmount + amount);
        }
      } else {
        const avg = balance.qty > 0 ? balance.amount / balance.qty : 0;
        const amount = line.amount ? round2(Number(line.amount)) : round2(qty * avg);
        balance.qty = round4(balance.qty - qty);
        balance.amount = round2(balance.amount - amount);
        if (isCurrent) {
          row.outQty = round4(row.outQty + qty);
          row.outAmount = round2(row.outAmount + amount);
        }
      }

      if (before || isCurrent) state.set(code, balance);
      if (isCurrent) {
        row.closeQty = balance.qty;
        row.closeAmount = balance.amount;
      }
    }
  }

  // 期初 = 期末 + 出 - 入
  const result: InventoryRow[] = [];
  rows.forEach((row) => {
    row.openQty = round4(row.closeQty - row.inQty + row.outQty);
    row.openAmount = round2(row.closeAmount - row.inAmount + row.outAmount);
    row.avgPrice = row.closeQty ? round4(row.closeAmount / row.closeQty) : 0;
    result.push(row);
  });
  return result;
}

/** 收发明细：按时间顺序列出本期每一行，带结存 */
export function computeInventoryDetail(
  data: InventoryData,
  periodKey: string
): InventoryDetailRow[] {
  const docs = sortedDocs(data.docs);
  const balances = new Map<string, { qty: number; amount: number }>();
  const rows: InventoryDetailRow[] = [];
  const itemOf = (code: string) => data.items.find((item) => item.code === code);

  for (const doc of docs) {
    const docPeriod = doc.date.slice(0, 7);
    for (const line of doc.lines) {
      const item = itemOf(line.itemCode);
      if (!item) continue;
      const balance = balances.get(line.itemCode) || { qty: 0, amount: 0 };
      const qty = Number(line.qty) || 0;
      let inQty = 0;
      let outQty = 0;
      let inAmount = 0;
      let outAmount = 0;
      let price = 0;

      if (doc.kind === 'in') {
        inQty = qty;
        inAmount = lineAmount(line);
        price = qty ? round4(inAmount / qty) : 0;
        balance.qty = round4(balance.qty + qty);
        balance.amount = round2(balance.amount + inAmount);
      } else {
        outQty = qty;
        price = balance.qty > 0 ? round4(balance.amount / balance.qty) : 0;
        outAmount = line.amount ? round2(Number(line.amount)) : round2(qty * price);
        balance.qty = round4(balance.qty - qty);
        balance.amount = round2(balance.amount - outAmount);
      }
      balances.set(line.itemCode, balance);

      if (docPeriod === periodKey) {
        rows.push({
          docId: doc.id,
          date: doc.date,
          kind: doc.kind,
          number: doc.number,
          note: doc.note,
          itemCode: item.code,
          itemName: item.name,
          unit: item.unit,
          inQty,
          inPrice: doc.kind === 'in' ? price : 0,
          inAmount,
          outQty,
          outPrice: doc.kind === 'out' ? price : 0,
          outAmount,
          balanceQty: balance.qty,
          balanceAmount: balance.amount,
        });
      }
    }
  }
  return rows;
}

export function nextDocNumber(docs: InventoryDoc[], kind: InventoryDocKind, date: string): string {
  const prefix = `${kind === 'in' ? '入' : '出'}-${date.slice(0, 7).replace('-', '')}-`;
  const max = docs
    .filter((doc) => doc.kind === kind && doc.date.slice(0, 7) === date.slice(0, 7))
    .reduce((acc, doc) => {
      const tail = Number((doc.number || '').slice(prefix.length));
      return Number.isFinite(tail) && tail > acc ? tail : acc;
    }, 0);
  return prefix + String(max + 1).padStart(3, '0');
}

export function newInventoryDoc(kind: InventoryDocKind, date: string): InventoryDoc {
  return {
    id: `inv-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
    kind,
    date,
    note: '',
    lines: [{ itemCode: '', qty: 0, price: 0 }],
  };
}
