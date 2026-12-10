import auth, { AuthParams } from '@/utils/authentication';
import { getUser } from '@/utils/auth';
import { useEffect, useMemo, useState } from 'react';

export type IRoute = AuthParams & {
  name: string;
  key: string;
  // 当前页是否展示面包屑
  breadcrumb?: boolean;
  children?: IRoute[];
  // 当前路由是否渲染菜单项，若为 true 则不会在菜单中显示，但可通过路由地址访问。
  ignore?: boolean;
};

/** 工作空间：账套级（某家客户的账） / 工作台（机构级，管理全部客户） */
export type WorkspaceScope = 'enterprise' | 'global';

/** 账套级菜单：跟着企业切换走，只放这家客户的业务 */
export const enterpriseRoutes: IRoute[] = [
  {
    name: '代账工作台',
    key: 'bookkeeping',
    children: [
      { name: '财务台账', key: 'bookkeeping/ledger' },
      { name: '发票与归组', key: 'bookkeeping/invoices' },
      { name: '银行对账', key: 'bookkeeping/bank' },
      { name: '期初余额', key: 'bookkeeping/opening' },
      { name: '科目表', key: 'bookkeeping/accounts' },
      { name: '凭证模板', key: 'bookkeeping/templates' },
      { name: '票据凭证模板', key: 'bookkeeping/ticket-templates' },
      { name: '现金流量项目', key: 'bookkeeping/cashflow' },
      { name: '凭证回收站', key: 'bookkeeping/recycle' },
      { name: '结转结账', key: 'bookkeeping/closing' },
      { name: '账簿报表', key: 'bookkeeping/reports' },
      {
        name: 'menu.user',
        key: 'user',
        ignore: true,
        children: [{ name: 'menu.user.setting', key: 'user/setting' }],
      },
      {
        // 仅管理员可见：用叶子名做资源名，普通用户（只有 read）会被过滤掉
        name: '管理空间',
        key: 'admin',
        requiredPermissions: [{ resource: '平台概况', actions: ['*'] }],
        children: [
          { name: '平台概况', key: 'admin/overview' },
          { name: '用户管理', key: 'admin/users' },
          { name: '数据管理', key: 'admin/data' },
          { name: '系统设置', key: 'admin/settings' },
        ],
      },
    ],
  },
];

/** 工作台（机构级）：与具体客户无关，管理客户与系统配置 */
export const globalRoutes: IRoute[] = [
  {
    name: '工作台',
    key: 'global',
    children: [
      { name: '新建客户', key: 'bookkeeping/enterprise' },
      { name: '客户总览', key: 'bookkeeping/clients' },
      { name: '导入外部账套', key: 'bookkeeping/migrate' },
      { name: '数据导入', key: 'bookkeeping/import' },
      { name: '对账报告', key: 'bookkeeping/reconcile' },
      { name: '数据管理', key: 'bookkeeping/data' },
      { name: '操作日志', key: 'bookkeeping/audit' },
      { name: '凭证模板', key: 'bookkeeping/templates' },
      { name: '票据凭证模板', key: 'bookkeeping/ticket-templates' },
      { name: '现金流量项目', key: 'bookkeeping/cashflow' },
      { name: '凭证回收站', key: 'bookkeeping/recycle' },
      {
        // 仅管理员可见：用叶子名做资源名，普通用户（只有 read）会被过滤掉
        name: '管理空间',
        key: 'admin',
        requiredPermissions: [{ resource: '平台概况', actions: ['*'] }],
        children: [
          { name: '平台概况', key: 'admin/overview' },
          { name: '用户管理', key: 'admin/users' },
          { name: '数据管理', key: 'admin/data' },
          { name: '系统设置', key: 'admin/settings' },
        ],
      },
      {
        name: 'menu.dashboard',
        key: 'dashboard',
        ignore: true,
        children: [
          { name: 'menu.dashboard.workplace', key: 'dashboard/workplace' },
          {
            name: 'menu.dashboard.monitor',
            key: 'dashboard/monitor',
            requiredPermissions: [
              { resource: 'menu.dashboard.monitor', actions: ['write'] },
            ],
          },
        ],
      },
      {
        name: 'menu.visualization',
        key: 'visualization',
        ignore: true,
        children: [
          {
            name: 'menu.visualization.dataAnalysis',
            key: 'visualization/data-analysis',
            requiredPermissions: [
              { resource: 'menu.visualization.dataAnalysis', actions: ['read'] },
            ],
          },
          {
            name: 'menu.visualization.multiDimensionDataAnalysis',
            key: 'visualization/multi-dimension-data-analysis',
            requiredPermissions: [
              {
                resource: 'menu.visualization.dataAnalysis',
                actions: ['read', 'write'],
              },
              {
                resource: 'menu.visualization.multiDimensionDataAnalysis',
                actions: ['write'],
              },
            ],
            oneOfPerm: true,
          },
        ],
      },
      {
        name: 'menu.list',
        key: 'list',
        ignore: true,
        children: [
          { name: 'menu.list.searchTable', key: 'list/search-table' },
          { name: 'menu.list.cardList', key: 'list/card' },
        ],
      },
      {
        name: 'menu.form',
        key: 'form',
        ignore: true,
        children: [
          {
            name: 'menu.form.group',
            key: 'form/group',
            requiredPermissions: [
              { resource: 'menu.form.group', actions: ['read', 'write'] },
            ],
          },
          {
            name: 'menu.form.step',
            key: 'form/step',
            requiredPermissions: [
              { resource: 'menu.form.step', actions: ['read'] },
            ],
          },
        ],
      },
      {
        name: 'menu.profile',
        key: 'profile',
        ignore: true,
        children: [{ name: 'menu.profile.basic', key: 'profile/basic' }],
      },
      {
        name: 'menu.result',
        key: 'result',
        ignore: true,
        children: [
          { name: 'menu.result.success', key: 'result/success', breadcrumb: false },
          { name: 'menu.result.error', key: 'result/error', breadcrumb: false },
        ],
      },
      {
        name: 'menu.exception',
        key: 'exception',
        ignore: true,
        children: [
          { name: 'menu.exception.403', key: 'exception/403' },
          { name: 'menu.exception.404', key: 'exception/404' },
          { name: 'menu.exception.500', key: 'exception/500' },
        ],
      },
      {
        name: 'menu.user',
        key: 'user',
        ignore: true,
        children: [
          { name: 'menu.user.info', key: 'user/info' },
          { name: 'menu.user.setting', key: 'user/setting' },
        ],
      },
    ],
  },
];

export const getRoutes = (scope: WorkspaceScope = 'enterprise'): IRoute[] =>
  scope === 'global' ? globalRoutes : enterpriseRoutes;

/** 默认落地页：每个空间各有一个 */
export const defaultKeyOf = (scope: WorkspaceScope): string =>
  scope === 'global' ? 'bookkeeping/enterprise' : 'bookkeeping/ledger';

// 兼容旧引用
export const routes: IRoute[] = enterpriseRoutes;

export const getName = (path: string, routes) => {
  return routes.find((item) => {
    const itemPath = `/${item.key}`;
    if (path === itemPath) {
      return item.name;
    } else if (item.children) {
      return getName(path, item.children);
    }
  });
};

export const generatePermission = (role: string) => {
  const actions = role === 'admin' ? ['*'] : ['read'];
  const result = {};
  const walk = (list: IRoute[]) => {
    list.forEach((item) => {
      if (item.children) {
        walk(item.children);
      } else {
        result[item.name] = actions;
      }
    });
  };
  walk(enterpriseRoutes);
  walk(globalRoutes);
  return result;
};

const useRoute = (
  userPermission,
  scope: WorkspaceScope = 'enterprise'
): [IRoute[], string] => {
  const filterRoute = (routes: IRoute[], arr = []): IRoute[] => {
    if (!routes.length) {
      return [];
    }
    for (const route of routes) {
      // 管理空间只对 admin 开放，直接按登录角色拦截，不依赖权限表
      if (route.key === 'admin' && getUser()?.role !== 'admin') {
        continue;
      }
      const { requiredPermissions, oneOfPerm } = route;
      let visible = true;
      if (requiredPermissions) {
        visible = auth({ requiredPermissions, oneOfPerm }, userPermission);
      }

      if (!visible) {
        continue;
      }
      if (route.children && route.children.length) {
        const newRoute = { ...route, children: [] };
        filterRoute(route.children, newRoute.children);
        if (newRoute.children.length) {
          arr.push(newRoute);
        }
      } else {
        arr.push({ ...route });
      }
    }

    return arr;
  };

  const [permissionRoute, setPermissionRoute] = useState(() =>
    filterRoute(getRoutes(scope))
  );

  useEffect(() => {
    setPermissionRoute(filterRoute(getRoutes(scope)));
  }, [JSON.stringify(userPermission), scope]);

  const defaultRoute = useMemo(() => {
    const first = permissionRoute[0];
    if (first) {
      const firstRoute = first?.children?.[0]?.key || first.key;
      return firstRoute;
    }
    return '';
  }, [permissionRoute]);

  return [permissionRoute, defaultRoute];
};

export default useRoute;
