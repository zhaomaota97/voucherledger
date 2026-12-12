import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { useHistory } from 'react-router-dom';
import { Layout, Menu, Spin, Result, Button } from '@arco-design/web-react';
import cs from 'classnames';
import {
  IconDashboard,
  IconList,
  IconSettings,
  IconFile,
  IconApps,
  IconCheckCircle,
  IconExclamationCircle,
  IconUser,
  IconMenuFold,
  IconMenuUnfold,
  IconBook,
} from '@arco-design/web-react/icon';
import { useSelector } from 'react-redux';
import qs from 'query-string';
import NProgress from 'nprogress';
import Navbar from './components/NavBar';
import MultiTab, { loadOpenTabs, saveOpenTabs, TabItem } from './components/MultiTab';
import { PeriodScopeProvider, normalizePeriod, shortPeriodLabel } from '@/bookkeeping/period-scope';
import Tour, { TourStep } from './components/Tour';
import { getUser, getToken } from '@/utils/auth';
import Footer from './components/Footer';
import useRoute, { IRoute } from '@/routes';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { isArray } from './utils/is';
import useLocale from './utils/useLocale';
import getUrlParams from './utils/getUrlParams';
import lazyload from './utils/lazyload';
import { GlobalState } from './store';
import styles from './style/layout.module.less';

const MenuItem = Menu.Item;
const SubMenu = Menu.SubMenu;

const Sider = Layout.Sider;
const Content = Layout.Content;

function getIconFromKey(key) {
  switch (key) {
    case 'dashboard':
      return <IconDashboard className={styles.icon} />;
    case 'list':
      return <IconList className={styles.icon} />;
    case 'form':
      return <IconSettings className={styles.icon} />;
    case 'profile':
      return <IconFile className={styles.icon} />;
    case 'visualization':
      return <IconApps className={styles.icon} />;
    case 'result':
      return <IconCheckCircle className={styles.icon} />;
    case 'exception':
      return <IconExclamationCircle className={styles.icon} />;
    case 'bookkeeping':
      return <IconBook className={styles.icon} />;
    case 'global':
      return <IconSettings className={styles.icon} />;
    case 'user':
      return <IconUser className={styles.icon} />;
    default:
      return <div className={styles['icon-empty']} />;
  }
}

function getFlattenRoutes(routes) {
  const mod = import.meta.glob('./pages/**/[a-z[]*.tsx');
  const res = [];
  function travel(_routes) {
    _routes.forEach((route) => {
      const visibleChildren = (route.children || []).filter(
        (child) => !child.ignore
      );
      if (route.key && (!route.children || !visibleChildren.length)) {
        try {
          route.component = lazyload(mod[`./pages/${route.key}/index.tsx`]);
          res.push(route);
        } catch (e) {
          console.log(route.key);
          console.error(e);
        }
      }

      if (isArray(route.children) && route.children.length) {
        travel(route.children);
      }
    });
  }
  travel(routes);
  return res;
}

const TOUR_STEPS: TourStep[] = [
  {
    selector: '#tour-menu',
    title: '左侧功能导航',
    desc: '这里按「代账工作台 / 工作台」分组。切到单家客户看账时用上面的分组，切到工作台可以管所有客户。',
  },
  {
    selector: '#tour-account',
    title: '客户与账套切换',
    desc: '在这里选择当前要处理的客户账套；选「工作台（全部客户）」则是机构视角。',
  },
  {
    selector: '#tour-period',
    title: '会计期间',
    desc: '切换要处理的月份。凭证、报表都按当前期间呈现；右侧期间列表只显示有数据的月份。',
  },
  {
    selector: '#tour-content',
    title: '主工作区',
    desc: '财务台账在这里录入凭证、导入发票；凭证 + 发票为一组。月末到这里做结转，然后出资产负债表、利润表、现金流量表和科目余额表。',
  },
  {
    selector: '#tour-btn',
    title: '随时重看',
    desc: '忘了怎么用就点这里重看引导。管理空间属于高级功能，不参与新手引导。',
  },
];

function PageLayout() {
  const urlParams = getUrlParams();
  const history = useHistory();
  const pathname = history.location.pathname;
  const search = history.location.search || '';
  const locationKey = pathname + search;
  const currentComponent = qs.parseUrl(pathname).url.slice(1);
  const locale = useLocale();
  const { settings, userLoading, userInfo } = useSelector(
    (state: GlobalState) => state
  );

  const { scope, period: entPeriod } = useEnterprise() as any;
  const [routes, defaultRoute] = useRoute(userInfo?.permissions, scope);
  const defaultSelectedKeys = [currentComponent || defaultRoute];
  const paths = (currentComponent || defaultRoute).split('/');
  /** 找到某个菜单项在路由树里的祖先分组 key（不含自己） */
  function findAncestorKeys(list: any[], targetKey: string, trail: string[] = []): string[] | null {
    for (const item of list || []) {
      if (item.key === targetKey) return trail;
      if (item.children && item.children.length) {
        const found = findAncestorKeys(item.children, targetKey, [...trail, item.key]);
        if (found) return found;
      }
    }
    return null;
  }

  const defaultOpenKeys = Array.from(
    new Set([
      routes[0]?.key,
      ...(findAncestorKeys(routes, (currentComponent || defaultRoute).replace(/^\//, '')) || []),
    ].filter(Boolean))
  );

  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [selectedKeys, setSelectedKeys] =
    useState<string[]>(defaultSelectedKeys);
  const [openKeys, setOpenKeys] = useState<string[]>(defaultOpenKeys);


  const [tourVisible, setTourVisible] = useState(false);

  // 新手引导：只有该账号「从未看过」时才自动播放；看过就只保留顶栏入口
  useEffect(() => {
    const start = () => setTourVisible(true);
    window.addEventListener('vl-start-tour', start);
    let timer = 0;
    if (!userLoading) {
      fetch('/api/auth/me', { headers: { Authorization: `Bearer ${getToken()}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((me) => {
          if (me && !me.tour_done) {
            timer = window.setTimeout(() => setTourVisible(true), 1500);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('vl-start-tour', start);
    };
  }, [userLoading]);

  const closeTour = () => {
    setTourVisible(false);
    fetch('/api/auth/tour-done', {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
    }).catch(() => undefined);
  };

  const routeMap = useRef<Map<string, React.ReactNode[]>>(new Map());  const menuMap = useRef<
    Map<string, { menuItem?: boolean; subMenu?: boolean }>
  >(new Map());

  const navbarHeight = 60;
  const menuWidth = collapsed ? 48 : settings.menuWidth;

  const showNavbar = settings.navbar && urlParams.navbar !== false;
  const showMenu = settings.menu && urlParams.menu !== false;
  const showFooter = settings.footer && urlParams.footer !== false;

  const flattenRoutes = useMemo(() => getFlattenRoutes(routes) || [], [routes]);
  const routeTitles = useMemo(() => {
    const map: Record<string, string> = {};
    (flattenRoutes || []).forEach((r: IRoute) => {
      map[r.key] = locale[r.name] || r.name;
    });
    return map;
  }, [flattenRoutes, locale]);
  const homePath = `/${defaultRoute}`;
  /** 页签按工作空间分桶：企业账套与全局工作台互不串页签 */
  const [tabsByScope, setTabsByScope] = useState<Record<string, TabItem[]>>(() => ({
    enterprise: loadOpenTabs('enterprise').filter((t) => t.key !== homePath),
    global: loadOpenTabs('global'),
  }));
  const openTabs = tabsByScope[scope] || [];
  const setOpenTabs = useCallback(
    (updater: (prev: TabItem[]) => TabItem[]) => {
      setTabsByScope((all) => {
        const prev = all[scope] || [];
        const next = updater(prev);
        if (next === prev) return all;
        saveOpenTabs(scope, next);
        return { ...all, [scope]: next };
      });
    },
    [scope]
  );
  const [remount, setRemount] = useState<Record<string, number>>({});
  /** 页签级查询期间覆盖：改过之后不再跟随顶部 */
  const [periodOverrides, setPeriodOverrides] = useState<Record<string, string>>({});
  const ENTRY_PAGES = ['/bookkeeping/voucher-new', '/bookkeeping/closing', '/bookkeeping/period-close'];
  const currentPeriod = normalizePeriod(entPeriod?.key || '2026-11');
  const periodForTab = (key: string) => {
    if (ENTRY_PAGES.includes(key.split('?')[0])) return currentPeriod;
    return periodOverrides[key] || currentPeriod;
  };
  const followAllPeriods = () => setPeriodOverrides({});
  useEffect(() => {
    setPeriodOverrides({});
    setRemount({});
  }, [scope]);

  // 切换工作空间时，剔除不属于当前空间的页签（避免串页签）
  useEffect(() => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => {
        if (t.pinned) return true;
        const path = t.key.split('?')[0];
        return flattenRoutes.some((r: IRoute) => `/${r.key}` === path);
      });
      return next.length === prev.length ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scope, flattenRoutes]);


  // 首页页签标题 & 固定不可关（只保留当前空间自己的首页，清掉越界的固定页签）
  useEffect(() => {
    // defaultRoute 可能随空间切换短暂滞后，确认它属于当前空间后再落页签
    const homeRoute = flattenRoutes.find((r: IRoute) => `/${r.key}` === homePath);
    if (!homeRoute) return;
    setOpenTabs((prev) => {
      const title = routeTitles[defaultRoute] || '首页';
      const rest = prev.filter((t) => !t.pinned);
      const home = { key: homePath, title, pinned: true };
      const changed =
        prev.length !== rest.length + 1 ||
        prev[0]?.key !== homePath ||
        prev[0]?.title !== title;
      if (!changed) return prev;
      const next = [home, ...rest];
      saveOpenTabs(scope, next);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultRoute, routeTitles, scope]);

  // 路由变化 -> 增加/更新页签（仅当前空间内的路由）
  useEffect(() => {
    if (!pathname) return;
    const exists = flattenRoutes.some((r: IRoute) => `/${r.key}` === pathname);
    if (!exists) return;
    if (pathname === '/') {
      history.replace(homePath);
      return;
    }
    const params = new URLSearchParams(search);
    const editRef = params.get('edit');
    const baseTitle = routeTitles[pathname.replace(/^\//, '')] || pathname.split('/').pop() || pathname;
    const attachRef = params.get('voucher');
    const title = editRef
      ? `改凭证 ${decodeURIComponent(editRef)}`
      : pathname.endsWith('/attachments-view') && attachRef
      ? `附件 ${decodeURIComponent(attachRef)}`
      : baseTitle;
    setOpenTabs((prev) => {
      const hit = prev.find((t) => t.key === locationKey);
      let next = prev;
      if (!hit) next = [...prev, { key: locationKey, title }];
      else if (hit.title !== title) next = prev.map((t) => (t.key === locationKey ? { ...t, title } : t));
      if (next !== prev) saveOpenTabs(scope, next);
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationKey, pathname, search, routeTitles, scope]);

  const closeTab = (key: string) => {
    setOpenTabs((prev) => {
      const tab = prev.find((t) => t.key === key);
      if (!tab || tab.pinned) return prev;
      const next = prev.filter((t) => t.key !== key);
      saveOpenTabs(scope, next);
      setPeriodOverrides((o) => {
        if (!(key in o)) return o;
        const copy = { ...o };
        delete copy[key];
        return copy;
      });
      if (key === locationKey) {
        const idx = prev.findIndex((t) => t.key === key);
        const target = next[Math.max(0, idx - 1)] || next[0];
        history.push(target ? target.key : homePath);
      }
      return next;
    });
  };

  const closeOthers = (key: string) => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.pinned || t.key === key);
      saveOpenTabs(scope, next);
      if (key !== locationKey) history.push(key);
      return next;
    });
  };

  const closeAll = () => {
    setOpenTabs((prev) => {
      const next = prev.filter((t) => t.pinned);
      saveOpenTabs(scope, next);
      history.push(homePath);
      return next;
    });
  };

  const refreshTab = (key: string) => {
    if (key !== locationKey) history.push(key);
    setRemount((m) => ({ ...m, [key]: (m[key] || 0) + 1 }));
  };

  const routeExists = flattenRoutes.some((r: IRoute) => `/${r.key}` === pathname);
  useEffect(() => {
    if (!routeExists) history.replace(homePath);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeExists, homePath, scope]);
  const pathOf = (key: string) => key.split('?')[0];

  /** 首页页签 = 第一个叶子路由（分组不能当首页） */
  const firstLeaf = useMemo(() => {
    const walk = (list: any[]): any => {
      for (const item of list || []) {
        if (item.children && item.children.length) {
          const found = walk(item.children);
          if (found) return found;
        } else {
          return item;
        }
      }
      return null;
    };
    return walk(routes);
  }, [routes]);


  function onClickMenuItem(key) {
    const currentRoute = flattenRoutes.find((r) => r.key === key);
    const component = currentRoute.component;
    const preload = component.preload();
    NProgress.start();
    preload.then(() => {
      history.push(currentRoute.path ? currentRoute.path : `/${key}`);
      NProgress.done();
    });
  }

  function toggleCollapse() {
    setCollapsed((collapsed) => !collapsed);
  }

  const paddingLeft = showMenu ? { paddingLeft: menuWidth } : {};
  const paddingTop = showNavbar ? { paddingTop: navbarHeight } : {};
  const paddingStyle = { ...paddingLeft, ...paddingTop };

  function renderRoutes(locale) {
    routeMap.current.clear();
    return function travel(_routes: IRoute[], level, parentNode = []) {
      return _routes.map((route) => {
        const { breadcrumb = true, ignore } = route;
        const iconDom = getIconFromKey(route.key);
        const titleDom = (
          <>
            {iconDom} {locale[route.name] || route.name}
          </>
        );

        routeMap.current.set(
          `/${route.key}`,
          breadcrumb ? [...parentNode, route.name] : []
        );

        const visibleChildren = (route.children || []).filter((child) => {
          const { ignore, breadcrumb = true } = child;
          if (ignore || route.ignore) {
            routeMap.current.set(
              `/${child.key}`,
              breadcrumb ? [...parentNode, route.name, child.name] : []
            );
          }

          return !ignore;
        });

        if (ignore) {
          return '';
        }
        if (visibleChildren.length) {
          menuMap.current.set(route.key, { subMenu: true });
          return (
            <SubMenu key={route.key} title={titleDom}>
              {travel(visibleChildren, level + 1, [...parentNode, route.name])}
            </SubMenu>
          );
        }
        menuMap.current.set(route.key, { menuItem: true });
        return <MenuItem key={route.key}>{titleDom}</MenuItem>;
      });
    };
  }

  function updateMenuStatus() {
    const menuKey = pathname.replace(/^\//, '');
    const newSelectedKeys: string[] = [menuKey];
    // 手风琴：只展开当前页面所在的那条分支
    const ancestors = findAncestorKeys(routes, menuKey) || [];
    setSelectedKeys(newSelectedKeys);
    setOpenKeys(ancestors);
  }

  useEffect(() => {
    updateMenuStatus();
  }, [pathname]);

  return (
    <Layout className={styles.layout}>
      <div
        className={cs(styles['layout-navbar'], {
          [styles['layout-navbar-hidden']]: !showNavbar,
        })}
      >
        <Navbar show={showNavbar} />
      </div>
      {userLoading ? (
        <Spin className={styles['spin']} />
      ) : (
        <Layout>
          {showMenu && (
            <Sider
              className={styles['layout-sider']}
              width={menuWidth}
              collapsed={collapsed}
              onCollapse={setCollapsed}
              trigger={null}
              collapsible
              breakpoint="xl"
              style={paddingTop}
            >
              <div className={styles['menu-wrapper']} id="tour-menu">
                <Menu
                  collapse={collapsed}
                  accordion
                  onClickMenuItem={onClickMenuItem}
                  selectedKeys={selectedKeys}
                  openKeys={openKeys}
                  onClickSubMenu={(key) => {
                    // 手风琴：点谁就只展开那条分支
                    const ancestors = findAncestorKeys(routes, String(key)) || [];
                    setOpenKeys(Array.from(new Set([...ancestors, String(key)])));
                  }}
                >
                  {renderRoutes(locale)(routes, 1)}
                </Menu>
              </div>
              <div className={styles['collapse-btn']} onClick={toggleCollapse}>
                {collapsed ? <IconMenuUnfold /> : <IconMenuFold />}
              </div>
            </Sider>
          )}
          <Layout className={styles['layout-content']} style={paddingStyle} id="tour-content">
            <MultiTab
              tabs={openTabs.map((tab) => {
                const eff = periodForTab(tab.key);
                return eff !== currentPeriod
                  ? { ...tab, badge: shortPeriodLabel(eff) }
                  : { ...tab, badge: undefined };
              })}
              activeKey={locationKey}
              onSelect={(key) => history.push(key)}
              onClose={closeTab}
              onCloseOthers={closeOthers}
              onCloseAll={closeAll}
              onRefresh={refreshTab}
              onFollowAll={followAllPeriods}
            />
            <div className={styles['layout-content-wrapper']}>
              <Content>
                {openTabs.map((tab) => {
                  const route = flattenRoutes.find((r: IRoute) => `/${r.key}` === tab.key.split('?')[0]);
                  if (!route) return null;
                  const Comp = route.component;
                  const eff = periodForTab(tab.key);
                  const allowOverride = !ENTRY_PAGES.includes(pathOf(tab.key));
                  return (
                    <div
                      key={tab.key}
                      style={{ display: tab.key === locationKey ? 'block' : 'none' }}
                    >
                      <PeriodScopeProvider
                        value={{
                          currentKey: currentPeriod,
                          queryKey: eff,
                          overridden: allowOverride && !!periodOverrides[tab.key],
                          allowOverride,
                          setQueryKey: (key: string) =>
                            setPeriodOverrides((prev) => ({ ...prev, [tab.key]: key })),
                          resetToCurrent: () =>
                            setPeriodOverrides((prev) => {
                              const next = { ...prev };
                              delete next[tab.key];
                              return next;
                            }),
                        }}
                      >
                        <Comp key={`${tab.key}#${remount[tab.key] || 0}`} />
                      </PeriodScopeProvider>
                    </div>
                  );
                })}
                {!routeExists && (
                  <div style={{ padding: '80px 24px', textAlign: 'center' }}>
                    <Result
                      status="404"
                      title="页面不存在"
                      subTitle="这个地址没有对应的页面，可能是链接过期或账套已删除。"
                      extra={
                        <Button type="primary" onClick={() => history.push(homePath)}>
                          回到首页
                        </Button>
                      }
                    />
                  </div>
                )}
              </Content>
            </div>
            {showFooter && <Footer />}
          </Layout>
        </Layout>
      )}
      <Tour visible={tourVisible} steps={TOUR_STEPS} onClose={closeTour} />
    </Layout>
  );
}

export default PageLayout;
