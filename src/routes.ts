import auth, { AuthParams } from '@/utils/authentication';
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

/** 工作空间：账套级（某家客户的账） / 机构级（全局配置） */
export type WorkspaceScope = 'enterprise' | 'global';

/** 账套级菜单：跟着企业切换走，只放这家客户的业务 */
export const enterpriseRoutes: IRoute[] = [
  {
    name: '代账工作台',
    key: 'bookkeeping',
    children: [
      { name: '业务全景', key: 'bookkeeping/blueprint' },
      { name: '期初余额', key: 'bookkeeping/opening' },
      { name: '科目表', key: 'bookkeeping/accounts' },
      { name: '发票与归组', key: 'bookkeeping/invoices' },
      { name: '财务台账', key: 'bookkeeping/ledger' },
      { name: '结转结账', key: 'bookkeeping/closing' },
      { name: '账簿报表', key: 'bookkeeping/reports' },
    ],
  },
];

/** 机构级菜单：与具体客户无关的全局配置页 */
export const globalRoutes: IRoute[] = [
  {
    name: '全局配置',
    key: 'global',
    children: [
      { name: '客户总览', key: 'bookkeeping/clients' },
      { name: '凭证模板', key: 'bookkeeping/templates' },
      { name: '新建客户', key: 'bookkeeping/enterprise' },
      { name: '导入外部账套', key: 'bookkeeping/migrate' },
      { name: '数据管理', key: 'bookkeeping/data' },
      { name: '操作日志', key: 'bookkeeping/audit' },
    ],
  },
];

export const getRoutes = (scope: WorkspaceScope = 'enterprise'): IRoute[] =>
  scope === 'global' ? globalRoutes : enterpriseRoutes;

/** 默认落地页：每个空间各有一个 */
export const defaultKeyOf = (scope: WorkspaceScope): string =>
  scope === 'global' ? 'bookkeeping/templates' : 'bookkeeping/blueprint';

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
