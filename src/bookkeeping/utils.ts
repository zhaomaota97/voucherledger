import type { Invoice, Voucher, VoucherEntry } from './types';
import type { AccountRow } from './accounts';
import { buildLinesForInvoice } from './templateEngine';

/**
 * 用「票据凭证模板」生成整组分录；无匹配模板或试算不平衡时返回 null，调用方回退旧规则。
 */
const buildEntriesFromTemplate = (
  group: Invoice[],
  voucherId: string,
  accounts?: AccountRow[]
): VoucherEntry[] | null => {
  const first = group[0];
  const built = buildLinesForInvoice({
    direction: first.direction,
    type: first.type,
    templateName: first.templateName,
    lines: group.flatMap((invoice) => invoice.lines || []),
    amount: group.reduce((sum, invoice) => sum + (Number(invoice.amount) || 0), 0),
    tax: group.reduce((sum, invoice) => sum + (Number(invoice.tax) || 0), 0),
    total: group.reduce((sum, invoice) => sum + (Number(invoice.total) || 0), 0),
    counterparty: group.map((invoice) => invoice.counterparty).join('、'),
  });
  if (!built) return null;
  const nameOf = (code: string) =>
    (accounts || []).find((account) => account.code === code)?.name || '';
  return built.lines.map((line, index) => ({
    id: `${voucherId}-${index + 1}`,
    summary: line.summary,
    accountCode: line.accountNumber,
    accountName: line.accountName || nameOf(line.accountNumber),
    debit: line.debit,
    credit: line.credit,
  }));
};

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
  draft: '未审核',
  audited: '已审核',
  posted: '已记账',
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

/** 按名称 + 类别挑一个科目，取不到就用兜底 */
const accountsPick = (
  accounts: AccountRow[] | undefined,
  pattern: RegExp,
  category: string,
  fallback: { code: string; name: string }
) => {
  if (!accounts || !accounts.length) return fallback;
  const hits = accounts.filter((row) => pattern.test(row.name) && row.category === category);
  if (!hits.length) return fallback;
  const best = [...hits].sort((left, right) => left.code.length - right.code.length)[0];
  return { code: best.code, name: best.name };
};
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

export const generateVouchers = (  invoices: Invoice[],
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
      status: 'draft',
      source: 'invoice',
      templateName: first.templateName,
      invoiceIds: group.map((invoice) => invoice.id),
      entries: buildEntriesFromTemplate(group, id, options.accounts) ?? buildEntries(group, id, options.accounts),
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

/**
 * 口头记账用的快捷凭证。
 *
 * 科目按当前账套的科目表解析（支持 5xxx / 6xxx），凭证号按业务日期的月份生成，
 * 序号取该月已有凭证的最大序号 +1——早期版本把月份和科目都写死了，
 * 换到别的月份会重号、换到 5xxx 账套会挂到不存在的科目上。
 */
export const createManualVoucher = (
  type: QuickEntryType,
  amount: number,
  summary: string,
  date: string,
  existingVouchers: Voucher[],
  options: { accounts?: AccountRow[]; periodKey?: string } = {}
): Voucher => {
  const monthTag = (options.periodKey || date.slice(0, 7)).replace('-', '');
  const prefix = `记-${monthTag}-`;
  const maxSequence = existingVouchers
    .filter((voucher) => voucher.number.startsWith(prefix))
    .reduce((max, voucher) => {
      const tail = Number(voucher.number.slice(prefix.length));
      return Number.isFinite(tail) && tail > max ? tail : max;
    }, 0);
  const sequence = maxSequence + 1;
  const id = `v-manual-${Date.now()}`;

  const roles = resolveInvoiceRoles(options.accounts);
  const text = summary || quickEntryLabels[type];
  let entries: VoucherEntry[] = [];
  let templateName = '';

  if (type === 'salary') {
    templateName = '工资计提';
    const payroll = accountsPick(options.accounts, /职工薪酬|应付工资/, 'liability', {
      code: '2211',
      name: '应付职工薪酬',
    });
    // 没有科目表时沿用标准编码，保持与旧版本一致
    const salaryExpense =
      options.accounts && options.accounts.length
        ? roles.expense('工资')
        : { code: '6602', name: '管理费用—工资' };

    entries = [
      entry(`${id}-1`, text || '计提员工工资', salaryExpense.code, salaryExpense.name, amount, 0),
      entry(`${id}-2`, text || '计提员工工资', payroll.code, payroll.name, 0, amount),
    ];
  }
  if (type === 'bank_fee') {
    templateName = '银行手续费';
    const finance = accountsPick(options.accounts, /财务费用/, 'profit', { code: '6603', name: '财务费用' });
    entries = [
      entry(`${id}-1`, text || '银行手续费', finance.code, finance.name, amount, 0),
      entry(`${id}-2`, text || '银行手续费', roles.bank.code, roles.bank.name, 0, amount),
    ];
  }
  if (type === 'tax') {
    templateName = '税费缴纳';
    const taxPayable = accountsPick(options.accounts, /应交税费/, 'liability', { code: '2221', name: '应交税费' });
    entries = [
      entry(`${id}-1`, text || '缴纳税费', taxPayable.code, taxPayable.name, amount, 0),
      entry(`${id}-2`, text || '缴纳税费', roles.bank.code, roles.bank.name, 0, amount),
    ];
  }
  if (type === 'reimburse') {
    templateName = '员工报销';
    entries = [
      entry(`${id}-1`, text || '员工报销', roles.expense('其他').code, roles.expense('其他').name, amount, 0),
      entry(`${id}-2`, text || '员工报销', roles.bank.code, roles.bank.name, 0, amount),
    ];
  }

  return {
    id,
    number: `${prefix}${String(sequence).padStart(3, '0')}`,
    date,
    summary: summary || quickEntryLabels[type],
    status: 'draft',
    source: 'manual',
    templateName,
    invoiceIds: [],
    entries,
    createdAt: new Date().toISOString(),
  };
};



// ---------------------------------------------------------------------------
// 自定义分录（口头记账的自由录入）
// ---------------------------------------------------------------------------

export interface CustomLine {
  /** 科目编码 */
  accountCode: string;
  /** 借方金额，0 表示没有 */
  debit: number;
  /** 贷方金额，0 表示没有 */
  credit: number;
  /** 行摘要，留空用整张凭证的摘要 */
  summary?: string;
}

export interface CustomVoucherInput {
  date: string;
  summary: string;
  lines: CustomLine[];
  periodKey?: string;
}

/**
 * 校验自定义分录。
 * 返回错误信息数组，空数组表示可以生成凭证。
 */
export function validateCustomLines(lines: CustomLine[]): string[] {
  const errors: string[] = [];
  const usable = lines.filter(
    (line) => line.accountCode && (Math.abs(line.debit) > 0.0001 || Math.abs(line.credit) > 0.0001)
  );

  if (usable.length < 2) errors.push('至少要有两条有金额的分录');
  const duplicateSide = usable.filter((line) => Math.abs(line.debit) > 0.0001 && Math.abs(line.credit) > 0.0001);
  if (duplicateSide.length) errors.push('同一行不能同时填借方和贷方');

  const debit = Math.round(usable.reduce((sum, line) => sum + Math.abs(line.debit), 0) * 100) / 100;
  const credit = Math.round(usable.reduce((sum, line) => sum + Math.abs(line.credit), 0) * 100) / 100;
  if (debit === 0 && credit === 0) errors.push('金额不能全为 0');
  else if (Math.abs(debit - credit) > 0.005) {
    errors.push('借贷不平：借方 ' + debit.toFixed(2) + '，贷方 ' + credit.toFixed(2));
  }
  return errors;
}

/**
 * 生成自定义分录凭证。
 *
 * 与快捷记账一样：凭证号按月份生成、序号取该月最大 +1，
 * 科目名称从传入的科目表里取，保证和账套科目一致。
 */
export function createCustomVoucher(
  input: CustomVoucherInput,
  existingVouchers: Voucher[],
  accounts?: AccountRow[]
): Voucher {
  const errors = validateCustomLines(input.lines);
  if (errors.length) throw new Error(errors[0]);

  const monthTag = (input.periodKey || input.date.slice(0, 7)).replace('-', '');
  const prefix = '记-' + monthTag + '-';
  const maxSequence = existingVouchers
    .filter((voucher) => voucher.number.startsWith(prefix))
    .reduce((max, voucher) => {
      const tail = Number(voucher.number.slice(prefix.length));
      return Number.isFinite(tail) && tail > max ? tail : max;
    }, 0);
  const sequence = maxSequence + 1;
  const id = 'v-custom-' + Date.now();

  const nameOf = (code: string) => {
    const hit = (accounts || []).find((account) => account.code === code);
    return hit ? hit.name : code;
  };

  const entries: VoucherEntry[] = input.lines
    .filter((line) => line.accountCode && (Math.abs(line.debit) > 0.0001 || Math.abs(line.credit) > 0.0001))
    .map((line, index) =>
      entry(
        id + '-' + (index + 1),
        line.summary || input.summary || '手工录入',
        line.accountCode,
        nameOf(line.accountCode),
        Math.round(Math.abs(line.debit) * 100) / 100,
        Math.round(Math.abs(line.credit) * 100) / 100
      )
    );

  return {
    id,
    number: prefix + String(sequence).padStart(3, '0'),
    date: input.date,
    summary: input.summary || '手工录入',
    status: 'draft',
    source: 'manual',
    templateName: '手工分录',
    invoiceIds: [],
    entries,
    createdAt: new Date().toISOString(),
  };
}


// ---------------------------------------------------------------------------
// 凭证修改与删除
// ---------------------------------------------------------------------------

/**
 * 在原有凭证上改摘要、日期与分录。
 *
 * 保留凭证号、来源、模板名、关联发票与附件——会计改的是内容，不是身份。
 * 凭证号不重排，避免打乱已打印/已交付的编号。
 */
export function applyVoucherEdit(
  voucher: Voucher,
  input: { date: string; summary: string; lines: CustomLine[] },
  accounts?: AccountRow[]
): Voucher {
  const errors = validateCustomLines(input.lines);
  if (errors.length) throw new Error(errors[0]);

  const nameOf = (code: string) => {
    const hit = (accounts || []).find((account) => account.code === code);
    return hit ? hit.name : code;
  };

  const entries = input.lines
    .filter((line) => line.accountCode && (Math.abs(line.debit) > 0.0001 || Math.abs(line.credit) > 0.0001))
    .map((line, index) =>
      entry(
        voucher.id + '-e' + (index + 1),
        line.summary || input.summary || voucher.summary,
        line.accountCode,
        nameOf(line.accountCode),
        Math.round(Math.abs(line.debit) * 100) / 100,
        Math.round(Math.abs(line.credit) * 100) / 100
      )
    );

  return {
    ...voucher,
    date: input.date,
    summary: input.summary || voucher.summary,
    entries,
  };
}

/** 凭证能否修改：结转凭证与已锁定期间都不允许 */
export function canEditVoucher(voucher: Voucher, locked: boolean): { ok: boolean; reason: string } {
  if (voucher.source === 'closing') {
    return { ok: false, reason: '期末结转凭证由系统生成，请用「反结账」撤销整期结转' };
  }
  if (locked) return { ok: false, reason: '本期已结账锁定，请先反结账' };
  return { ok: true, reason: '' };
}

/**
 * 删除凭证并解除发票关联。
 *
 * 发票生成的凭证被删除后，发票要退回「待生成」，否则这张票会永远挂在
 * 一张不存在的凭证上。
 */
export function removeVoucher(
  vouchers: Voucher[],
  invoices: Invoice[],
  voucherId: string
): { vouchers: Voucher[]; invoices: Invoice[]; releasedInvoices: number } {
  const target = vouchers.find((voucher) => voucher.id === voucherId);
  if (!target) return { vouchers, invoices, releasedInvoices: 0 };

  const ids = new Set(target.invoiceIds);
  let released = 0;
  const nextInvoices = invoices.map((invoice) => {
    if (!ids.has(invoice.id)) return invoice;
    released += 1;
    return { ...invoice, status: 'pending' as const, voucherId: undefined };
  });

  return {
    vouchers: vouchers.filter((voucher) => voucher.id !== voucherId),
    invoices: nextInvoices,
    releasedInvoices: released,
  };
}
