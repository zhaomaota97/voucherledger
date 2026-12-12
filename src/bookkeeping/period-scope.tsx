import React, { createContext, useContext } from 'react';

/**
 * 期间作用域：
 * - currentKey：账套「当前会计期间」（顶部选择器），决定录凭证、结账等
 * - queryKey：本页签的「查询期间」，默认等于 currentKey，用户手动改后独立
 *
 * 这样多页签可以各自看不同月份，同时录入类页面始终跟随当前会计期间。
 */
export interface PeriodScopeValue {
  /** 账套当前会计期间，格式 YYYY-MM */
  currentKey: string;
  /** 本页签当前使用的查询期间，格式 YYYY-MM */
  queryKey: string;
  /** 是否被用户手动改过（改过后不再跟随顶部） */
  overridden: boolean;
  /** 本页签是否允许改期间（录入类页面为 false） */
  allowOverride: boolean;
  setQueryKey: (key: string) => void;
  resetToCurrent: () => void;
}

const defaultScope: PeriodScopeValue = {
  currentKey: '',
  queryKey: '',
  overridden: false,
  allowOverride: true,
  setQueryKey: () => undefined,
  resetToCurrent: () => undefined,
};

const PeriodScopeContext = createContext<PeriodScopeValue>(defaultScope);

export const PeriodScopeProvider = PeriodScopeContext.Provider;

export function usePeriodScope(): PeriodScopeValue {
  return useContext(PeriodScopeContext);
}

/** 页面里取「本页签查询期间」（YYYY-MM） */
export function useQueryPeriod(): string {
  return useContext(PeriodScopeContext).queryKey;
}

export function normalizePeriod(value?: string): string {
  const raw = String(value || '').replace('/', '-');
  if (!raw) return '';
  const m = raw.match(/^(\d{4})-(\d{1,2})/);
  if (m) return `${m[1]}-${String(Number(m[2])).padStart(2, '0')}`;
  return raw.slice(0, 7);
}

/** 生成某年的 12 个期间选项 */
export function periodOptions(centerKey: string) {
  const year = Number((centerKey || '2026').slice(0, 4)) || 2026;
  const years = [year - 1, year, year + 1];
  const list: { label: string; value: string }[] = [];
  years.forEach((y) => {
    for (let m = 1; m <= 12; m += 1) {
      const mm = String(m).padStart(2, '0');
      list.push({ label: `${y}年第${m}期`, value: `${y}-${mm}` });
    }
  });
  return list;
}

/** 页签徽标用的短标签，如 10月 */
export function shortPeriodLabel(key: string): string {
  const month = Number((key || '').slice(5, 7));
  return month ? `${month}月` : '';
}
