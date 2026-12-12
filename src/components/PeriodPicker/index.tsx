import React from 'react';
import { Select, Space, Tooltip } from '@arco-design/web-react';
import { IconUndo } from '@arco-design/web-react/icon';
import { periodOptions, shortPeriodLabel, usePeriodScope } from '@/bookkeeping/period-scope';

/**
 * 页面内的「查询期间」选择器。
 * 默认跟随账套当前期间；用户改过之后该页签独立，不再被顶部带走。
 */
export default function PeriodPicker({ size = 'small', width = 140 }: { size?: 'mini' | 'small' | 'default'; width?: number }) {
  const { currentKey, queryKey, overridden, allowOverride, setQueryKey, resetToCurrent } = usePeriodScope();
  if (!allowOverride) return null;

  return (
    <Space size={4}>
      <Select
        size={size}
        style={{ width }}
        value={queryKey || currentKey}
        options={periodOptions(currentKey)}
        onChange={(v) => setQueryKey(String(v))}
      />
      {overridden ? (
        <Tooltip content={`回到当前会计期间（${currentKey}）`}>
          <a onClick={resetToCurrent} style={{ fontSize: 12 }}>
            <IconUndo /> 回到当前期
          </a>
        </Tooltip>
      ) : (
        <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>
          当前期{shortPeriodLabel(currentKey) ? ` ${shortPeriodLabel(currentKey)}` : ''}
        </span>
      )}
    </Space>
  );
}
