import type { Invoice, Voucher, VoucherEntry } from './types';
import type { AccountRow } from './accounts';

export const formatMoney = (value: number, digits = 2) =>
  new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value);

export const formatSignedMoney = (value: number) => {
  if (value === 0) return '—';
  const prefix = value < 0 ? '-' : '';
  return `${prefix}${formatMoney(Math.abs(value))}`;
};

export const formatDate = (date: string) => {
  const [, month, day] = date.split('-');
  return `${Number(month)}月${Number(day)}日`;
};

export const formatTaxRate = (rate: number) => `${Math.round(rate * 100)}%`;

export const invoiceStatusText = {
  pending: '待生成',
  needs_review: '需确认',
  generated: '已生成',
} as const;

export const voucherStatusText = {
  posted: '已入账',
} as const;

export const entry = (
  id: string,
  summary: string,
  accountCode: string,
  accountName: string,
  debit: number,
  credit: number,
): VoucherEntry => ({ id, summary, accountCode, accountName, debit, credit });

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const inferInputTemplate = (description: string) => {
  if (/云|服务器|软件|技术|信息服务/.test(description)) return '进项费用—云服务';
  if (/办公|耗材|打印纸|文具/.test(description)) return '进项费用—办公用品';
  // 铁路/航空客票、住宿、打车等真实票据都归到差旅，不需要人工确认
  if (
    /铁路|客票|机票|航空|住宿|酒店|客房|差旅|交通|客运|打车|网约车|出租汽车|过路|通行费|停车/.test(
      description
    )
  ) {
    return '进项费用—差旅费';
  }
  if (/快递|物流|运输|货运/.test(description)) return '进项费用—运费';
  if (/餐饮|餐费|食品|饮料|咖啡/.test(description)) return '进项费用—业务招待费';
  if (/房租|租金|物业|水电|电费|水费/.test(description)) return '进项费用—水电物业';
  if (/通信|电话|话费|宽带/.test(description)) return '进项费用—通信费';
  if (/外包|制作|印刷|物料/.test(description)) return '进项成本—制作费';
  return '进项费用—其他';
};

export const inferInvoiceTemplate = (direction: Invoice['direction'], description: string) =>
  direction === 'output' ? '销项服务收入' : inferInputTemplate(description);

/** 发票生成凭证时用到的「角色科目」 */
const resolveInvoiceRoles = (accounts?: AccountRow[]) => {
  const find = (pattern: RegExp, category: string, fallback: { code: string; name: string }) => {
    if (!accounts || !accounts.length) return fallback;
    const hits = accounts.filter(
      (account) => pattern.test(account.name) && account.category === category
    );
    if (!hits.length) return fallback;
    // 同级多个命中时取编码最短的（上级科目），避免把某个客户的明细科目当成公共科目
    const best = [...hits].sort((left, right) => left.code.length - right.code.length)[0];
    return { code: best.code, name: best.name };
  };
  return {
    receivable: find(/应收/, 'asset', { code: '1122', name: '应收账款' }),
    bank: find(/银行/, 'asset', { code: '1002', name: '银行存款' }),
    payable: find(/应付/, 'liability', { code: '2202', name: '应付账款' }),
    revenue: find(/主营|收入/, 'profit', { code: '6001', name: '主营业务收入' }),
    vatOutput: find(/销项/, 'liability', { code: '22210105', name: '应交税费—应交增值税（销项税额）' }),
    vatInput: find(/进项/, 'liability', { code: '22210101', name: '应交税费—应交增值税（进项税额）' }),
    /** 费用类：按模板关键字找，找不到退回管理费用 */
    expense: (template: string) => {
      if (accounts && accounts.length) {
        const keywords = [/云|软件/, /办公/, /差旅/, /运费|物流/, /招待|餐饮/, /水电|物业/, /通信|电话/];
        const keys = ['云服务', '办公', '差旅', '运费', '业务招待', '水电物业', '通信'];
        const index = keys.findIndex((key) => template.includes(key));
        if (index >= 0) {
          const hit = accounts.find((account) => account.category === 'profit' && keywords[index].test(account.name));
          if (hit) return { code: hit.code, name: hit.name };
        }
        const admin = accounts.find(
          (account) => account.category === 'profit' && /管理?费用/.test(account.name)
        );
        if (admin) return { code: admin.code, name: admin.name };
      }
      return { code: '660299', name: '管理费用—其他' };
    },
  };
};

/** 取一组发票所在期间的月末日期，用于凭证日期与编号 */
const voucherDateOf = (invoices: Invoice[], periodKey?: string) => {
  if (periodKey && /^\d{4}-\d{2}$/.test(periodKey)) {
    const [year, month] = periodKey.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    return `${periodKey}-${String(lastDay).padStart(2, '0')}`;
  }
  const dates = invoices.map((invoice) => invoice.date).filter(Boolean).sort();
  const latest = dates[dates.length - 1] || '2026-11-30';
  const key = latest.slice(0, 7);
  const [year, month] = key.split('-').map(Number);
  const lastDay = new Date(year, month, 0).getDate();
  return `${key}-${String(lastDay).padStart(2, '0')}`;
};
const buildEntries = (group: Invoice[], voucherId: string, accounts?: AccountRow[]): VoucherEntry[] => {
  const totalAmount = sum(group.map((invoice) => invoice.amount));
  const totalTax = sum(group.map((invoice) => invoice.tax));
  const total = totalAmount + totalTax;
  const direction = group[0].direction;
  const template = group[0].templateName;
  const first = group[0];

  const roles = resolveInvoiceRoles(accounts);

  if (direction === 'output') {
    return [
      entry(`${voucherId}-1`, `应收${first.counterparty}款项`, roles.receivable.code, roles.receivable.name, total, 0),
      entry(`${voucherId}-2`, '确认服务收入', roles.revenue.code, roles.revenue.name, 0, totalAmount),
      entry(`${voucherId}-3`, '销项税额', roles.vatOutput.code, roles.vatOutput.name, 0, totalTax),
    ];
  }

  // 制作费/外包计入成本，其余按模板走费用科目
  let debitAccount = roles.expense(template);
  if (template.includes('制作') || template.includes('外包')) {
    const costAccount =
      accounts && accounts.length
        ? accounts.find((account) => account.category === 'profit' && /成本/.test(account.name))
        : undefined;
    debitAccount = costAccount
      ? { code: costAccount.code, name: costAccount.name }
      : { code: '6401', name: '主营业务成本—制作费' };
  }
  const creditAccount = template.includes('办公') ? roles.payable : roles.bank;

  return [
    entry(`${voucherId}-1`, first.lines.map((item) => item.description).join('、'), debitAccount.code, debitAccount.name, totalAmount, 0),
    entry(`${voucherId}-2`, '进项税额', roles.vatInput.code, roles.vatInput.name, totalTax, 0),
    entry(`${voucherId}-3`, `支付${first.counterparty}款项`, creditAccount.code, creditAccount.name, 0, total),
  ];
};

export const generateVouchers = (
  invoices: Invoice[],
  existingVouchers: Voucher[],
  options: { accounts?: AccountRow[]; periodKey?: string } = {}
) => {
  const grouped = new Map<string, Invoice[]>();
  invoices.forEach((invoice) => {
    const key = `${invoice.direction}::${invoice.templateName}`;
    grouped.set(key, [...(grouped.get(key) ?? []), invoice]);
  });

  const date = voucherDateOf(invoices, options.periodKey);
  const monthTag = date.slice(0, 7).replace('-', '');
  let sequence = existingVouchers.length;
  const created: Voucher[] = [];
  grouped.forEach((group) => {
    sequence += 1;
    const id = `v-${Date.now()}-${sequence}`;
    const first = group[0];
    const voucher: Voucher = {
      id,
      number: `记-${monthTag}-${String(sequence).padStart(3, '0')}`,
      date,
      summary: first.direction === 'output'
        ? `确认${group.map((invoice) => invoice.counterparty).join('、')}收入`
        : `确认${group.map((invoice) => invoice.counterparty).join('、')}费用`,
      status: 'posted',
      source: 'invoice',
      templateName: first.templateName,
      invoiceIds: group.map((invoice) => invoice.id),
      entries: buildEntries(group, id, options.accounts),
      createdAt: new Date().toISOString(),
    };
    created.push(voucher);
  });

  return created;
};

export type QuickEntryType = 'salary' | 'bank_fee' | 'tax' | 'reimburse';

export const quickEntryLabels: Record<QuickEntryType, string> = {
  salary: '计提工资',
  bank_fee: '银行手续费',
  tax: '缴纳税费',
  reimburse: '员工报销',
};

export const createManualVoucher = (
  type: QuickEntryType,
  amount: number,
  summary: string,
  date: string,
  existingVouchers: Voucher[],
): Voucher => {
  const sequence = existingVouchers.length + 1;
  const id = `v-manual-${Date.now()}`;
  let entries: VoucherEntry[] = [];
  let templateName = '';

  if (type === 'salary') {
    templateName = '工资计提';
    entries = [
      entry(`${id}-1`, summary || '计提员工工资', '6602', '管理费用—工资', amount, 0),
      entry(`${id}-2`, summary || '计提员工工资', '2211', '应付职工薪酬', 0, amount),
    ];
  }
  if (type === 'bank_fee') {
    templateName = '银行手续费';
    entries = [
      entry(`${id}-1`, summary || '银行手续费', '6603', '财务费用—手续费', amount, 0),
      entry(`${id}-2`, summary || '银行手续费', '1002', '银行存款', 0, amount),
    ];
  }
  if (type === 'tax') {
    templateName = '税费缴纳';
    entries = [
      entry(`${id}-1`, summary || '缴纳税费', '2221', '应交税费', amount, 0),
      entry(`${id}-2`, summary || '缴纳税费', '1002', '银行存款', 0, amount),
    ];
  }
  if (type === 'reimburse') {
    templateName = '员工报销';
    entries = [
      entry(`${id}-1`, summary || '员工报销', '660299', '管理费用—其他', amount, 0),
      entry(`${id}-2`, summary || '员工报销', '1002', '银行存款', 0, amount),
    ];
  }

  return {
    id,
    number: `记-202611-${String(sequence).padStart(3, '0')}`,
    date,
    summary: summary || quickEntryLabels[type],
    status: 'posted',
    source: 'manual',
    templateName,
    invoiceIds: [],
    entries,
    createdAt: new Date().toISOString(),
  };
};

