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
import useRoute, { IRoute, defaultKeyOf } from '@/routes';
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

const TOUR_VERSION = 2;

const PAGE_ANCHORS = ['#tour-content .arco-card'];
/** 页面没有合适的框选目标时，居中显示说明（不整屏挖洞） */
const NO_ANCHOR: string[] = [];

const TOUR_STEPS: TourStep[] = [
  {
    selectors: PAGE_ANCHORS,
    path: '/bookkeeping/ledger',
    title: '每月数据从哪来',
    desc: '两条来源：① 电子税务局下载的发票 Excel；② 口头的零星业务（比如「给李凡发 5000 工资」）。两者最终都会变成记账凭证，汇总进财务台账。',
  },
  {
    selectors: ['#tour-import-invoice'],
    path: '/bookkeeping/ledger',
    title: '第 1 步：导入发票 Excel',
    desc: '点「导入发票」上传税局明细表。规则：一个发票号 = 一张发票，同一发票号的多行合并成一张票（多行不拆票）。上传后先进「导入预览」，确认才生成凭证。',
  },
  {
    selectors: ['#tour-import-voucher'],
    path: '/bookkeeping/ledger',
    title: '第 2 步：没有发票的业务',
    desc: '发工资、银行手续费这类没有发票的业务，用「导入凭证」或「口头记账」补录，形成「只有凭证、没有发票」的组。',
  },
  {
    selectors: ['#tour-import-einvoice'],
    path: '/bookkeeping/ledger',
    title: '第 3 步：挂上电子发票原件',
    desc: '「导入电子发票」支持 PDF / OFD / XML，也支持「清单 + 影像」的 zip。原件按发票号自动挂到对应凭证，以后查账直接看原件，不用打印纸质票。',
  },
  {
    selectors: PAGE_ANCHORS,
    path: '/bookkeeping/templates',
    title: '记账凭证模板 = 生成规则',
    desc: '凭证由「凭证模板」这条规则生成：几种业务就配几条模板。一张凭证只能由一个模板生成；同一模板下的 1 张或多张发票可以合并成一张凭证。',
  },
  {
    selectors: PAGE_ANCHORS,
    path: '/bookkeeping/invoices',
    title: '一组 = 一张凭证 + 它的发票',
    desc: '财务台账就是这些「组」的集合。这里按发票号把凭证与发票绑成组，销项 / 进项 / 费用分池管理；只有凭证没有发票的（工资）也能成组。',
  },
  {
    selectors: ['#tour-evoucher-head'],
    path: '/bookkeeping/evoucher-pool',
    title: '凭证与电子发票绑定',
    desc: '电子凭证池集中存放原件，并显示它挂在哪张凭证上。凭证 + 电子发票已绑定，就不需要再打印纸质版归档。',
  },
  {
    selectors: PAGE_ANCHORS,
    path: '/bookkeeping/closing',
    title: '月末结转',
    desc: '结转是特殊凭证，不手工录：系统按固定公式，用上月凭证生成（例如结转损益）。做完结转再结账，本月账就封账。',
  },
  {
    selectors: ['#tour-content .arco-tabs-header-nav'],
    path: '/bookkeeping/reports',
    title: '四张报表',
    desc: '资产负债表、利润表、现金流量表、科目余额表，每月各一份。取数规则：上月报表 + 本月全部记账凭证。',
  },
  {
    selectors: ['#tour-content .arco-tabs-header-nav'],
    path: '/bookkeeping/ledger-query',
    title: '总账和明细账',
    desc: '总账、明细账由本月全部凭证汇总而来。最终交付给客户的是：财务台账 + 四张报表 + 总账/明细账。',
  },
  {
    selector: '#tour-btn',
    title: '随时重看',
    desc: '忘了流程就点这里重看。新版引导每人再出现一次，看完之后不再自动弹出。',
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
  /** 引导开始前的页签/页面快照：结束引导后恢复，别把导览开的页签留给用户 */
  const tourSnapshot = useRef<{ scope: string; tabs: TabItem[]; pathname: string; search: string } | null>(null);
  /** 由后半段注册的「恢复页签」执行器（避免这里引用尚未声明的 tabsByScope） */
  const tourRestoreRef = useRef<(() => void) | null>(null);

  // 新手引导：按版本号判断——看过旧版(或没看过)的用户会再看到一次新版，看完不再自动弹
  const openTour = useCallback(() => {
    if (!tourSnapshot.current) {
      tourSnapshot.current = { scope, tabs: loadOpenTabs(scope), pathname, search };
    }
    setTourVisible(true);
  }, [scope, pathname, search]);

  useEffect(() => {
    const start = () => openTour();
    window.addEventListener('vl-start-tour', start);
    let timer = 0;
    if (!userLoading) {
      fetch('/api/auth/me', { headers: { Authorization: `Bearer ${getToken()}` } })
        .then((r) => (r.ok ? r.json() : null))
        .then((me) => {
          const seenVersion = Number(me?.tour_version || 0);
          if (me && seenVersion < TOUR_VERSION) {
            timer = window.setTimeout(() => openTour(), 600);
          }
        })
        .catch(() => undefined);
    }
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('vl-start-tour', start);
    };
  }, [userLoading, openTour]);

  const closeTour = () => {
    setTourVisible(false);
    fetch('/api/auth/tour-done', {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: TOUR_VERSION }),
    }).catch(() => undefined);

    tourRestoreRef.current?.();
    tourSnapshot.current = null;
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

    // 引导结束后：恢复开始前的页签与页面（导览期间跳过的页签一并关掉）
    useEffect(() => {
      tourRestoreRef.current = () => {
        const snap = tourSnapshot.current;
        if (!snap) return;
        setTabsByScope((all) => {
          saveOpenTabs(snap.scope, snap.tabs);
          return { ...all, [snap.scope]: snap.tabs };
        });
        const target = snap.pathname + (snap.search || '');
        if (target !== pathname + (search || '')) {
          history.push(target);
        }
      };
    }, [pathname, search, history]);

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



  // 首页页签标题 & 固定不可关（只保留当前空间自己的首页，清掉越界的固定页签）
  useEffect(() => {
    // scope / defaultRoute / flattenRoutes 在切换瞬间可能不同步：
    // 只有三者一致时才重算首页页签并裁剪越界页签，避免误删
    if (homePath !== `/${defaultKeyOf(scope)}`) return;
    const homeRoute = flattenRoutes.find((r: IRoute) => `/${r.key}` === homePath);
    if (!homeRoute) return;
    setOpenTabs((prev) => {
      const title = routeTitles[defaultRoute] || '首页';
      const rest = prev.filter(
        (t) => !t.pinned && flattenRoutes.some((r: IRoute) => `/${r.key}` === t.key.split('?')[0])
      );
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
  }, [defaultRoute, routeTitles, scope, flattenRoutes]);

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
      <Tour
          visible={tourVisible}
          steps={TOUR_STEPS}
          onClose={closeTour}
          onNavigate={(path) => {
            if (history.location.pathname !== path) {
              history.push(path);
            }
          }}
        />
    </Layout>
  );
}

export default PageLayout;
