/** 固定资产：类别、卡片与折旧计算（平均年限法，当月新增下月计提） */

export interface AssetCategory {
  code: string;
  name: string;
  /** 使用年限（月） */
  lifeMonths: number;
  /** 残值率，如 0.05 */
  salvageRate: number;
}

export interface AssetCard {
  id: string;
  code: string;
  name: string;
  categoryCode: string;
  /** 使用部门 */
  department?: string;
  /** 开始使用日期 YYYY-MM-DD */
  startDate: string;
  /** 原值 */
  originalCost: number;
  /** 已处置日期；有值则不再计提 */
  disposedAt?: string;
}

export interface AssetData {
  categories: AssetCategory[];
  cards: AssetCard[];
}

export interface AssetDepreciationRow {
  card: AssetCard;
  categoryName: string;
  lifeMonths: number;
  salvageRate: number;
  monthly: number;
  monthsUsed: number;
  current: number;
  accumulated: number;
  netValue: number;
}

export const emptyAssetData = (): AssetData => ({ categories: [], cards: [] });

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;

const monthIndex = (date: string) => {
  const [y, m] = String(date || '').split('-').map(Number);
  return Number.isFinite(y) && Number.isFinite(m) ? y * 12 + (m - 1) : NaN;
};

export function monthsBetween(startDate: string, periodKey: string): number {
  const start = monthIndex(startDate);
  const period = monthIndex(`${periodKey}-01`);
  if (!Number.isFinite(start) || !Number.isFinite(period)) return 0;
  return period - start;
}

export function categoryOf(data: AssetData, code: string): AssetCategory | undefined {
  return data.categories.find((category) => category.code === code);
}

/** 单张卡片某期间的折旧行 */
export function depreciationOf(
  data: AssetData,
  card: AssetCard,
  periodKey: string
): AssetDepreciationRow {
  const category = categoryOf(data, card.categoryCode);
  const lifeMonths = category?.lifeMonths || 60;
  const salvageRate = category?.salvageRate || 0.05;
  const salvage = round2((card.originalCost || 0) * salvageRate);
  const depreciable = round2((card.originalCost || 0) - salvage);
  const monthly = lifeMonths ? round2(depreciable / lifeMonths) : 0;

  const diff = monthsBetween(card.startDate, `${periodKey}-28`);
  const disposed = card.disposedAt ? card.disposedAt.slice(0, 7) < periodKey : false;
  // 当月新增下月计提：diff>=1 才计提
  const monthsUsed = Math.max(0, Math.min(diff, lifeMonths));
  const current = !disposed && diff >= 1 && diff <= lifeMonths ? monthly : 0;
  const accumulated = round2(Math.min(monthsUsed, lifeMonths) * monthly);

  return {
    card,
    categoryName: category?.name || '',
    lifeMonths,
    salvageRate,
    monthly,
    monthsUsed,
    current,
    accumulated,
    netValue: round2((card.originalCost || 0) - accumulated),
  };
}

export function computeDepreciation(data: AssetData, periodKey: string): AssetDepreciationRow[] {
  return data.cards.map((card) => depreciationOf(data, card, periodKey));
}

export function depreciationTotals(rows: AssetDepreciationRow[]) {
  return rows.reduce(
    (acc, row) => {
      acc.current += row.current;
      acc.accumulated += row.accumulated;
      acc.originalCost += row.card.originalCost || 0;
      acc.netValue += row.netValue;
      return acc;
    },
    { current: 0, accumulated: 0, originalCost: 0, netValue: 0 }
  );
}

export const newAssetCard = (periodKey: string): AssetCard => ({
  id: `asset-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
  code: '',
  name: '',
  categoryCode: '',
  department: '',
  startDate: `${periodKey}-01`,
  originalCost: 0,
});


export interface AssetAccounts {
  expense: { code: string; name: string };
  accumulated: { code: string; name: string };
}

/** 折旧凭证科目：借 管理费用、贷 累计折旧 */
export function pickAssetAccounts(accounts: any[] = []): AssetAccounts {
  const pick = (matcher: RegExp, fallback: { code: string; name: string }) => {
    const list = accounts || [];
    const hit = list.find((a: any) => matcher.test(a.name)) || list.find((a: any) => String(a.code).startsWith(fallback.code));
    return hit ? { code: String(hit.code), name: hit.name } : fallback;
  };
  return {
    expense: pick(/管理费用/, { code: '5602', name: '管理费用' }),
    accumulated: pick(/累计折旧/, { code: '1602', name: '累计折旧' }),
  };
}
