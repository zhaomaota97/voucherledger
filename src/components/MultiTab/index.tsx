import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dropdown, Menu, Message } from '@arco-design/web-react';
import { IconClose, IconRefresh, IconMore } from '@arco-design/web-react/icon';
import { useHistory, useLocation } from 'react-router-dom';
import styles from './index.module.less';

export interface MultiTabProps {
  /** 路由 key（不含前导斜杠） → 页面标题 */
  routeTitles: Record<string, string>;
  defaultPath: string;
  /** 点击「刷新」时通知外层重新挂载内容区 */
  onRefresh?: () => void;
}

interface TabItem {
  key: string;
  title: string;
}

const STORAGE_KEY = 'vl-open-tabs';

function loadTabs(): TabItem[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw);
    return Array.isArray(list) ? list.filter((t) => t && t.key) : [];
  } catch {
    return [];
  }
}

function saveTabs(tabs: TabItem[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tabs));
  } catch {
    /* ignore quota errors */
  }
}

/**
 * 多标签页（仿金蝶页签 / Arco Pro MultiTab）
 * - 打开过的页面自动成为页签，刷新浏览器后恢复
 * - 支持：关闭、关闭其他、关闭全部、刷新当前页
 * - 右键页签可快捷操作
 */
export default function MultiTab({ routeTitles, defaultPath, onRefresh }: MultiTabProps) {
  const history = useHistory();
  const location = useLocation();
  const pathname = location.pathname;
  const [tabs, setTabs] = useState<TabItem[]>(() => loadTabs());

  const titleOf = (path: string) => {
    const key = path.replace(/^\//, '');
    return routeTitles[key] || key.split('/').pop() || path;
  };

  // 当前地址变化时，确保页签存在
  useEffect(() => {
    if (!pathname || pathname === '/') return;
    setTabs((prev) => {
      if (prev.some((t) => t.key === pathname)) {
        if (prev.some((t) => t.key === pathname && t.title !== titleOf(pathname))) {
          const next = prev.map((t) => (t.key === pathname ? { ...t, title: titleOf(pathname) } : t));
          saveTabs(next);
          return next;
        }
        return prev;
      }
      const next = [...prev, { key: pathname, title: titleOf(pathname) }];
      saveTabs(next);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, routeTitles]);

  const activeKey = pathname;

  const goto = (key: string) => history.push(key);

  const closeTab = (key: string) => {
    setTabs((prev) => {
      const next = prev.filter((t) => t.key !== key);
      saveTabs(next);
      if (key === activeKey) {
        const idx = prev.findIndex((t) => t.key === key);
        const fallback = next[Math.max(0, idx - 1)] || next[0];
        history.push(fallback ? fallback.key : defaultPath);
      }
      return next;
    });
  };

  const closeOthers = (key: string) => {
    const keep = tabs.filter((t) => t.key === key);
    setTabs(keep);
    saveTabs(keep);
    if (activeKey !== key) history.push(key);
  };

  const closeAll = () => {
    setTabs([]);
    saveTabs([]);
    history.push(defaultPath);
  };

  const refresh = (key: string) => {
    if (key !== activeKey) history.push(key);
    if (onRefresh) onRefresh();
    Message.success('已刷新');
  };

  const menuFor = (tab: TabItem) => (
    <Menu onClickMenuItem={(key) => {
      if (key === 'close') closeTab(tab.key);
      if (key === 'others') closeOthers(tab.key);
      if (key === 'all') closeAll();
      if (key === 'refresh') refresh(tab.key);
    }}>
      <Menu.Item key="refresh"><IconRefresh /> 刷新</Menu.Item>
      <Menu.Item key="close" disabled={tabs.length <= 1}><IconClose /> 关闭当前</Menu.Item>
      <Menu.Item key="others">关闭其他</Menu.Item>
      <Menu.Item key="all">关闭全部</Menu.Item>
    </Menu>
  );

  if (tabs.length === 0) return null;

  return (
    <div className={styles.wrap}>
      <div className={styles.scroller}>
        {tabs.map((tab) => (
          <Dropdown key={tab.key} droplist={menuFor(tab)} trigger="contextMenu" position="bl">
            <div
              className={`${styles.tab} ${tab.key === activeKey ? styles.active : ''}`}
              onClick={() => goto(tab.key)}
              onAuxClick={(e) => {
                if (e.button === 1) closeTab(tab.key);
              }}
              title={tab.title}
            >
              <span className={styles.title}>{tab.title}</span>
              <IconClose
                className={styles.close}
                onClick={(e) => {
                  e.stopPropagation();
                  closeTab(tab.key);
                }}
              />
            </div>
          </Dropdown>
        ))}
      </div>
      <Dropdown droplist={menuFor(tabs.find((t) => t.key === activeKey) || tabs[0])} position="br">
        <div className={styles.more} title="页签操作">
          <IconMore />
        </div>
      </Dropdown>
    </div>
  );
}
