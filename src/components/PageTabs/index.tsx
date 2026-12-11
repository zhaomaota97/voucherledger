import React from 'react';

export interface PageTab {
  key: string;
  path: string;
  name: string;
  closable?: boolean;
}

interface Props {
  tabs: PageTab[];
  activeKey: string;
  onSelect: (tab: PageTab) => void;
  onClose: (tab: PageTab) => void;
}

/** 顶部页签栏：像金蝶账套那样，每打开一个页面就多一个页签 */
export default function PageTabs({ tabs, activeKey, onSelect, onClose }: Props) {
  if (!tabs.length) return null;
  return (
    <div className="vl-page-tabs">
      {tabs.map((tab) => (
        <div
          key={tab.key}
          className={`vl-page-tab${tab.key === activeKey ? ' active' : ''}`}
          onClick={() => onSelect(tab)}
          title={tab.name}
        >
          <span className="label">{tab.name}</span>
          {tab.closable !== false && (
            <span
              className="close"
              onClick={(e) => {
                e.stopPropagation();
                onClose(tab);
              }}
            >
              ×
            </span>
          )}
        </div>
      ))}
      <style>{`
        .vl-page-tabs {
          display: flex; align-items: flex-end; gap: 2px;
          padding: 0 12px; background: #f2f3f5; border-bottom: 1px solid #e5e6eb;
          overflow-x: auto; white-space: nowrap;
        }
        .vl-page-tab {
          display: inline-flex; align-items: center; gap: 6px;
          padding: 6px 12px; font-size: 13px; color: #4e5969;
          background: #e5e6eb; border-radius: 4px 4px 0 0; cursor: pointer;
          max-width: 200px;
        }
        .vl-page-tab .label { overflow: hidden; text-overflow: ellipsis; }
        .vl-page-tab.active { background: #fff; color: #165dff; font-weight: 500; }
        .vl-page-tab .close { font-size: 14px; line-height: 1; color: #86909c; }
        .vl-page-tab .close:hover { color: #f53f3f; }
      `}</style>
    </div>
  );
}
