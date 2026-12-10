export type AccountCategory = 'asset' | 'liability' | 'equity' | 'cost' | 'profit';
export type AccountDirection = 'debit' | 'credit';

export interface AccountRow {
  /** 科目编码，一级 4 位，明细按 4-2-2 递增 */
  code: string;
  name: string;
  category: AccountCategory;
  direction: AccountDirection;
  /** 是否启用；停用后不出现在期初和凭证里 */
  enabled?: boolean;
  /** 现金及现金等价物科目（来自财务软件的科目现金属性），现金流量表据此判定货币资金 */
  isCash?: boolean;
  /** 上级科目编码；一级科目为空 */
  parent?: string;
  /** 科目级次，一级为 1 */
  level?: number;
}

export const CATEGORY_LABEL: Record<AccountCategory, string> = {
  asset: '资产',
  liability: '负债',
  equity: '所有者权益',
  cost: '成本',
  profit: '损益',
};

export const DIRECTION_LABEL: Record<AccountDirection, string> = {
  debit: '借',
  credit: '贷',
};

/**
 * 小企业会计准则常用一级科目。
 * 只是种子：允许增删改，实际科目以每个账套保存的为准。
 */
export const STANDARD_ACCOUNTS: AccountRow[] = [
  // 资产
  { code: '1001', name: '库存现金', category: 'asset', direction: 'debit' },
  { code: '1002', name: '银行存款', category: 'asset', direction: 'debit' },
  { code: '1012', name: '其他货币资金', category: 'asset', direction: 'debit' },
  { code: '1121', name: '应收票据', category: 'asset', direction: 'debit' },
  { code: '1122', name: '应收账款', category: 'asset', direction: 'debit' },
  { code: '1123', name: '预付账款', category: 'asset', direction: 'debit' },
  { code: '1131', name: '应收股利', category: 'asset', direction: 'debit' },
  { code: '1132', name: '应收利息', category: 'asset', direction: 'debit' },
  { code: '1221', name: '其他应收款', category: 'asset', direction: 'debit' },
  { code: '1401', name: '材料采购', category: 'asset', direction: 'debit' },
  { code: '1402', name: '在途物资', category: 'asset', direction: 'debit' },
  { code: '1403', name: '原材料', category: 'asset', direction: 'debit' },
  { code: '1405', name: '库存商品', category: 'asset', direction: 'debit' },
  { code: '1408', name: '委托加工物资', category: 'asset', direction: 'debit' },
  { code: '1601', name: '固定资产', category: 'asset', direction: 'debit' },
  { code: '1602', name: '累计折旧', category: 'asset', direction: 'credit' },
  { code: '1604', name: '在建工程', category: 'asset', direction: 'debit' },
  { code: '1701', name: '无形资产', category: 'asset', direction: 'debit' },
  { code: '1702', name: '累计摊销', category: 'asset', direction: 'credit' },
  { code: '1801', name: '长期待摊费用', category: 'asset', direction: 'debit' },
  // 负债
  { code: '2001', name: '短期借款', category: 'liability', direction: 'credit' },
  { code: '2201', name: '应付票据', category: 'liability', direction: 'credit' },
  { code: '2202', name: '应付账款', category: 'liability', direction: 'credit' },
  { code: '2203', name: '预收账款', category: 'liability', direction: 'credit' },
  { code: '2211', name: '应付职工薪酬', category: 'liability', direction: 'credit' },
  { code: '2221', name: '应交税费', category: 'liability', direction: 'credit' },
  { code: '2231', name: '应付利息', category: 'liability', direction: 'credit' },
  { code: '2241', name: '其他应付款', category: 'liability', direction: 'credit' },
  { code: '2501', name: '长期借款', category: 'liability', direction: 'credit' },
  // 所有者权益
  { code: '4001', name: '实收资本', category: 'equity', direction: 'credit' },
  { code: '4002', name: '资本公积', category: 'equity', direction: 'credit' },
  { code: '4101', name: '盈余公积', category: 'equity', direction: 'credit' },
  { code: '4103', name: '本年利润', category: 'equity', direction: 'credit' },
  { code: '4104', name: '利润分配', category: 'equity', direction: 'credit' },
  // 成本
  { code: '5001', name: '生产成本', category: 'cost', direction: 'debit' },
  { code: '5101', name: '制造费用', category: 'cost', direction: 'debit' },
  { code: '5201', name: '劳务成本', category: 'cost', direction: 'debit' },
  // 损益
  { code: '6001', name: '主营业务收入', category: 'profit', direction: 'credit' },
  { code: '6051', name: '其他业务收入', category: 'profit', direction: 'credit' },
  { code: '6301', name: '营业外收入', category: 'profit', direction: 'credit' },
  { code: '6401', name: '主营业务成本', category: 'profit', direction: 'debit' },
  { code: '6402', name: '其他业务成本', category: 'profit', direction: 'debit' },
  { code: '6403', name: '税金及附加', category: 'profit', direction: 'debit' },
  { code: '6601', name: '销售费用', category: 'profit', direction: 'debit' },
  { code: '6602', name: '管理费用', category: 'profit', direction: 'debit' },
  { code: '6603', name: '财务费用', category: 'profit', direction: 'debit' },
  { code: '6711', name: '营业外支出', category: 'profit', direction: 'debit' },
  { code: '6801', name: '所得税费用', category: 'profit', direction: 'debit' },
];

export const defaultAccounts = (): AccountRow[] =>
  STANDARD_ACCOUNTS.map((account) => ({ ...account, enabled: true }));

/** 按编码排序；父级在子级前面 */
export const sortAccounts = (accounts: AccountRow[]): AccountRow[] =>
  [...accounts].sort((left, right) => left.code.localeCompare(right.code));

/** 根据一级科目推断类别与方向，用于新增科目时给默认值 */
export function inferCategory(code: string): {
  category: AccountCategory;
  direction: AccountDirection;
} {
  const head = code.slice(0, 1);
  switch (head) {
    case '1':
      return { category: 'asset', direction: 'debit' };
    case '2':
      return { category: 'liability', direction: 'credit' };
    case '4':
      return { category: 'equity', direction: 'credit' };
    case '5':
      return { category: 'cost', direction: 'debit' };
    case '6':
      // 收入类贷方，成本费用类借方
      return /^(60|61|63)/.test(code)
        ? { category: 'profit', direction: 'credit' }
        : { category: 'profit', direction: 'debit' };
    default:
      return { category: 'asset', direction: 'debit' };
  }
}

/** 校验：编码不为空且不重复 */
export function validateAccounts(accounts: AccountRow[]): string | null {
  const seen = new Set<string>();
  for (const account of accounts) {
    const code = account.code.trim();
    if (!code) return '存在空的科目编码';
    if (!/^\d{4,10}$/.test(code)) return `科目编码「${code}」必须是 4~10 位数字`;
    if (seen.has(code)) return `科目编码「${code}」重复`;
    seen.add(code);
    if (!account.name.trim()) return `科目「${code}」缺少名称`;
  }
  return null;
}
