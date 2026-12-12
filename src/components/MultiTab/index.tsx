import React from 'react';
import { Dropdown, Menu } from '@arco-design/web-react';
import { IconClose, IconRefresh, IconMore } from '@arco-design/web-react/icon';
import styles from './index.module.less';

export interface TabItem {
  key: string;
  title: string;
  /** 固定页签：不可关闭（首页） */
  pinned?: boolean;
  /** 查询期间与当前会计期间不一致时显示的徽标，如 10月 */
  badge?: string;
}

interface Props {
  tabs: TabItem[];
  activeKey: string;
  onSelect: (key: string) => void;
  onClose: (key: string) => void;
  onCloseOthers: (key: string) => void;
  onCloseAll: () => void;
  onRefresh: (key: string) => void;
  /** 所有页签的查询期间回到当前会计期间 */
  onFollowAll?: () => void;
}

const STORAGE_KEY = (scope: string) => `vl-open-tabs:${scope}`;

export function loadOpenTabs(scope = 'enterprise'): TabItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY(scope));
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((t) => t && t.key) : [];
  } catch {
    return [];
  }
}

export function saveOpenTabs(scope: string, tabs: TabItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY(scope), JSON.stringify(tabs));
  } catch {
    /* ignore */
  }
}

/**
 * 多标签页（仿金蝶页签 / Arco Pro MultiTab）
 * - 工作集导航：打开过的页面成为页签，可关闭/关闭其他/关闭全部/刷新
 * - 首页页签固定不可关闭
 * - 受控组件：状态由布局层持有，便于配合「保留页面状态」的渲染方式
 */
export default function MultiTab({
  tabs,
  activeKey,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseAll,
  onRefresh,
  onFollowAll,
}: Props) {
  if (!tabs.length) return null;

  const menuFor = (tab: TabItem) => (
    <Menu
      onClickMenuItem={(key) => {
        if (key === 'close') onClose(tab.key);
        if (key === 'others') onCloseOthers(tab.key);
        if (key === 'all') onCloseAll();
        if (key === 'refresh') onRefresh(tab.key);
        if (key === 'followAll' && onFollowAll) onFollowAll();
      }}
    >
      <Menu.Item key="refresh">
        <IconRefresh /> 刷新
      </Menu.Item>
      <Menu.Item key="close" disabled={tab.pinned || tabs.length <= 1}>
        <IconClose /> 关闭当前
      </Menu.Item>
      <Menu.Item key="others" disabled={tabs.length <= 1}>
        关闭其他
      </Menu.Item>
      <Menu.Item key="all">关闭全部</Menu.Item>
      <Menu.Item key="followAll" disabled={!onFollowAll}>
        全部跟随当前期间
      </Menu.Item>
    </Menu>
  );

  const active = tabs.find((t) => t.key === activeKey) || tabs[0];

  return (
    <div className={styles.wrap}>
      <div className={styles.scroller}>
        {tabs.map((tab) => (
          <Dropdown key={tab.key} droplist={menuFor(tab)} trigger="contextMenu" position="bl">
            <div
              className={`${styles.tab} ${tab.key === activeKey ? styles.active : ''}`}
              onClick={() => onSelect(tab.key)}
              onAuxClick={(e) => {
                if (e.button === 1 && !tab.pinned) onClose(tab.key);
              }}
              title={tab.title}
            >
              <span className={styles.title}>{tab.title}</span>
              {tab.badge && <span className={styles.badge}>{tab.badge}</span>}
              {!tab.pinned && (
                <IconClose
                  className={styles.close}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClose(tab.key);
                  }}
                />
              )}
            </div>
          </Dropdown>
        ))}
      </div>
      <Dropdown droplist={menuFor(active)} position="br">
        <div className={styles.more} title="页签操作">
          <IconMore />
        </div>
      </Dropdown>
    </div>
  );
}
