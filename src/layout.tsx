import React, { useState, useMemo, useRef, useEffect } from 'react';
import { Switch, Route, Redirect, useHistory } from 'react-router-dom';
import { Layout, Menu, Breadcrumb, Spin, Result, Button } from '@arco-design/web-react';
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
import PageTabs, { type PageTab } from './components/PageTabs';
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
  const currentComponent = qs.parseUrl(pathname).url.slice(1);
  const locale = useLocale();
  const { settings, userLoading, userInfo } = useSelector(
    (state: GlobalState) => state
  );

  const { scope } = useEnterprise();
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

  const [breadcrumb, setBreadCrumb] = useState([]);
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
  // 顶部页签：每打开一个页面就多一个，刷新后保留
  const TAB_KEY = 'vl_page_tabs_v2';
  const [tabs, setTabs] = useState<PageTab[]>(() => {
    try {
      const raw = sessionStorage.getItem(TAB_KEY);
      return raw ? (JSON.parse(raw) as PageTab[]) : [];
    } catch {
      return [];
    }
  });
  const activeTabKey = pathname.replace(/^\//, '');

  useEffect(() => {
    try {
      sessionStorage.setItem(TAB_KEY, JSON.stringify(tabs));
    } catch {
      /* ignore */
    }
  }, [tabs]);

  useEffect(() => {
    const homeKey = defaultRoute;
    setTabs((cur) => {
      const next = cur.filter((t) => t.key !== homeKey);
      const homeTab: PageTab = { key: homeKey, path: `/${homeKey}`, name: '首页', closable: false };
      const key = pathname.replace(/^\//, '');
      if (!key || key === homeKey) return [homeTab, ...next];
      if (next.some((t) => t.key === key)) return [homeTab, ...next];
      const route = flattenRoutes.find((r) => r.key === key);
      const name = (route && route.name) || key;
      return [homeTab, ...next, { key, path: `/${key}`, name, closable: true }];
    });
  }, [pathname, flattenRoutes, defaultRoute]);

  const closeTab = (tab: PageTab) => {
    setTabs((cur) => {
      const next = cur.filter((t) => t.key !== tab.key);
      if (tab.key === activeTabKey) {
        const fallback = next[next.length - 1];
        if (fallback) history.push(fallback.path);
        else history.push(`/${defaultRoute}`);
      }
      return next;
    });
  };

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
    const routeConfig = routeMap.current.get(pathname);
    setBreadCrumb(routeConfig || []);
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
            <div className={styles['layout-content-wrapper']}>
              <PageTabs
                tabs={tabs}
                activeKey={activeTabKey}
                onSelect={(tab) => history.push(tab.path)}
                onClose={closeTab}
              />
              {!!breadcrumb.length && (
                <div className={styles['layout-breadcrumb']}>
                  <Breadcrumb>
                    {breadcrumb.map((node, index) => (
                      <Breadcrumb.Item key={index}>
                        {typeof node === 'string' ? locale[node] || node : node}
                      </Breadcrumb.Item>
                    ))}
                  </Breadcrumb>
                </div>
              )}
              <Content>
                <Switch>
                  {flattenRoutes.map((route, index) => {
                    return (
                      <Route
                        key={index}
                        path={`/${route.key}`}
                        component={route.component}
                      />
                    );
                  })}
                  <Route exact path="/">
                    <Redirect to={`/${defaultRoute}`} />
                  </Route>
                  <Route path="*">
                    <div style={{ padding: '80px 24px', textAlign: 'center' }}>
                      <Result
                        status="404"
                        title="页面不存在"
                        subTitle="这个地址没有对应的页面，可能是链接过期或账套已删除。"
                        extra={
                          <Button type="primary" onClick={() => history.push(`/${defaultRoute}`)}>
                            回到首页
                          </Button>
                        }
                      />
                    </div>
                  </Route>
                </Switch>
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
