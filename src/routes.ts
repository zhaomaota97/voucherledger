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

/** 管理员专属分组（普通用户会被过滤掉） */
const adminGroup = (): IRoute => ({
  name: '管理空间',
  key: 'admin',
  requiredPermissions: [{ resource: '平台概况', actions: ['*'] }],
  children: [
    { name: '平台概况', key: 'admin/overview' },
    { name: '用户管理', key: 'admin/users' },
    { name: '数据管理', key: 'admin/data' },
    { name: '系统设置', key: 'admin/settings' },
  ],
});

const userSettingGroup = (): IRoute => ({
  name: 'menu.user',
  key: 'user',
  ignore: true,
  children: [{ name: 'menu.user.setting', key: 'user/setting' }],
});

/** 账套级菜单：日常做账 + 基础设置；不放机构级工具 */
export const enterpriseRoutes: IRoute[] = [
  {
    name: '代账工作台',
    key: 'bookkeeping',
    children: [
      {
        name: '凭证',
        key: 'voucher-group',
        children: [
          { name: '录凭证', key: 'bookkeeping/voucher-new' },
          { name: '查凭证', key: 'bookkeeping/vouchers' },
            { name: '附件预览', key: 'bookkeeping/attachments-view', ignore: true },
            { name: '导入预览', key: 'bookkeeping/import-preview', ignore: true },
            { name: '导入凭证', key: 'bookkeeping/import', ignore: true },
            { name: '凭证模板编辑', key: 'bookkeeping/voucher-template-edit', ignore: true },
            { name: '票据模板编辑', key: 'bookkeeping/ticket-template-edit', ignore: true },
            { name: '票据模板试算', key: 'bookkeeping/ticket-template-preview', ignore: true },
          { name: '凭证册', key: 'bookkeeping/book' },
          { name: '发票与归组', key: 'bookkeeping/invoices' },
            { name: '电子凭证池', key: 'bookkeeping/evoucher-pool' },
        ],
      },
      {
        name: '工资',
        key: 'payroll-group',
        children: [{ name: '工资表', key: 'bookkeeping/payroll' }],
      },
      {
        name: '库存',
        key: 'inventory-group',
        children: [{ name: '存货管理', key: 'bookkeeping/inventory' }],
      },
      {
        name: '资产',
        key: 'asset-group',
        children: [{ name: '固定资产', key: 'bookkeeping/assets' }],
      },
      {
        name: '账簿',
        key: 'book-group',
        children: [
          { name: '财务台账', key: 'bookkeeping/ledger' },
          { name: '总账', key: 'bookkeeping/general-ledger' },
          { name: '明细账', key: 'bookkeeping/detail-ledger' },
          { name: '科目余额表', key: 'bookkeeping/trial-balance' },
          { name: '凭证汇总表', key: 'bookkeeping/summary' },
          { name: '多栏账', key: 'bookkeeping/multi-column' },
          { name: '数量金额明细账', key: 'bookkeeping/qty-amount' },
          { name: '数量金额总账', key: 'bookkeeping/qty-gl' },
          { name: '核算项目余额表', key: 'bookkeeping/aux-project' },
          { name: '核算项目明细账', key: 'bookkeeping/aux-detail' },
          { name: '银行对账', key: 'bookkeeping/bank' },
          { name: '期初余额', key: 'bookkeeping/opening' },
          { name: '账簿查询（全部）', key: 'bookkeeping/ledger-query' },
        ],
      },
      {
        name: '报表',
        key: 'report-group',
        children: [
          { name: '资产负债表', key: 'bookkeeping/balance-sheet' },
          { name: '利润表', key: 'bookkeeping/income-statement' },
          { name: '现金流量表', key: 'bookkeeping/cash-flow-statement' },
          { name: '简易现金流量表', key: 'bookkeeping/cashflow-simple' },
          { name: '标准现金流量表', key: 'bookkeeping/cashflow-standard' },
          { name: '纳税一览表', key: 'bookkeeping/tax' },
          { name: '账簿报表（全部）', key: 'bookkeeping/reports' },
        ],
      },
      {
        name: '结账',
        key: 'close-group',
        children: [
          { name: '期末结转', key: 'bookkeeping/closing' },
          { name: '结账', key: 'bookkeeping/period-close' },
          { name: '检测报告', key: 'bookkeeping/inspection' },
        ],
      },
      {
        name: '设置',
        key: 'settings',
        children: [
          { name: '科目表', key: 'bookkeeping/accounts' },
            { name: '辅助核算', key: 'bookkeeping/aux-accounting' },
          { name: '凭证模板', key: 'bookkeeping/templates' },
          { name: '票据凭证模板', key: 'bookkeeping/ticket-templates' },
          { name: '现金流量项目', key: 'bookkeeping/cashflow' },
          { name: '结算模板', key: 'bookkeeping/settle-templates' },
          { name: '凭证字', key: 'bookkeeping/voucher-words' },
          { name: '附件管理', key: 'bookkeeping/attachments' },
          { name: '凭证回收站', key: 'bookkeeping/recycle' },
          { name: '操作日志', key: 'bookkeeping/op-logs' },
            { name: '系统参数', key: 'bookkeeping/system-params' },
          { name: '备份与恢复', key: 'bookkeeping/backup' },
            { name: '数据同步', key: 'bookkeeping/sync-center' },
        ],
      },
      userSettingGroup(),
      adminGroup(),
    ],
  },
];


/** 工作台（机构级）：日常用 + 系统工具收纳 */
export const globalRoutes: IRoute[] = [
  {
    name: '工作台',
    key: 'global',
    children: [
      { name: '客户总览', key: 'bookkeeping/clients' },
      { name: '新建客户', key: 'bookkeeping/enterprise' },

      userSettingGroup(),
      adminGroup(),
    ],
  },
];

export const getRoutes = (scope: WorkspaceScope = 'enterprise'): IRoute[] =>
  scope === 'global' ? globalRoutes : enterpriseRoutes;

/** 默认落地页：每个空间各有一个 */
export const defaultKeyOf = (scope: WorkspaceScope): string =>
  scope === 'global' ? 'bookkeeping/clients' : 'bookkeeping/ledger';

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
    // 默认落地必须是「叶子页面」，不能是分组（现在第一层是 凭证/账簿/报表 等分组）
    const findLeaf = (list: IRoute[]): string => {
      for (const item of list || []) {
        if (item.children && item.children.length) {
          const found = findLeaf(item.children);
          if (found) return found;
        } else {
          return item.key;
        }
      }
      return '';
    };
    const first = permissionRoute[0];
    if (!first) return '';
    // 首页固定落在「财务台账」
    const has = (list: IRoute[]): boolean =>
      (list || []).some((r) => r.key === 'bookkeeping/ledger' || (r.children ? has(r.children) : false));
    if (has(permissionRoute)) return 'bookkeeping/ledger';
    return findLeaf([first]) || first.key;
  }, [permissionRoute]);

  return [permissionRoute, defaultRoute];
};

export default useRoute;
