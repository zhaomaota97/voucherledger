import type { Invoice, Voucher, VoucherEntry } from './types';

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

const buildEntries = (group: Invoice[], voucherId: string): VoucherEntry[] => {
  const totalAmount = sum(group.map((invoice) => invoice.amount));
  const totalTax = sum(group.map((invoice) => invoice.tax));
  const total = totalAmount + totalTax;
  const direction = group[0].direction;
  const template = group[0].templateName;
  const first = group[0];

  if (direction === 'output') {
    return [
      entry(`${voucherId}-1`, `应收${first.counterparty}款项`, '1122', '应收账款', total, 0),
      entry(`${voucherId}-2`, '确认设计服务收入', '6001', '主营业务收入', 0, totalAmount),
      entry(`${voucherId}-3`, '销项税额', '22210105', '应交税费—应交增值税（销项税额）', 0, totalTax),
    ];
  }

  let debitAccount = { code: '660299', name: '管理费用—其他' };
  if (template.includes('云服务')) debitAccount = { code: '660203', name: '管理费用—云服务费' };
  if (template.includes('办公')) debitAccount = { code: '660201', name: '管理费用—办公费' };
  if (template.includes('差旅')) debitAccount = { code: '660204', name: '管理费用—差旅费' };
  if (template.includes('运费')) debitAccount = { code: '660205', name: '管理费用—运费' };
  if (template.includes('业务招待')) debitAccount = { code: '660206', name: '管理费用—业务招待费' };
  if (template.includes('水电物业')) debitAccount = { code: '660207', name: '管理费用—水电物业费' };
  if (template.includes('通信')) debitAccount = { code: '660208', name: '管理费用—通信费' };
  if (template.includes('制作') || template.includes('外包')) debitAccount = { code: '6401', name: '主营业务成本—制作费' };

  return [
    entry(`${voucherId}-1`, first.lines.map((item) => item.description).join('、'), debitAccount.code, debitAccount.name, totalAmount, 0),
    entry(`${voucherId}-2`, '进项税额', '22210101', '应交税费—应交增值税（进项税额）', totalTax, 0),
    entry(`${voucherId}-3`, `支付${first.counterparty}款项`, template.includes('办公') ? '2202' : '1002', template.includes('办公') ? '应付账款' : '银行存款', 0, total),
  ];
};

export const generateVouchers = (invoices: Invoice[], existingVouchers: Voucher[]) => {
  const grouped = new Map<string, Invoice[]>();
  invoices.forEach((invoice) => {
    const key = `${invoice.direction}::${invoice.templateName}`;
    grouped.set(key, [...(grouped.get(key) ?? []), invoice]);
  });

  let sequence = existingVouchers.length;
  const created: Voucher[] = [];
  grouped.forEach((group) => {
    sequence += 1;
    const id = `v-${Date.now()}-${sequence}`;
    const first = group[0];
    const voucher: Voucher = {
      id,
      number: `记-202611-${String(sequence).padStart(3, '0')}`,
      date: '2026-11-30',
      summary: first.direction === 'output'
        ? `确认${group.map((invoice) => invoice.counterparty).join('、')}收入`
        : `确认${group.map((invoice) => invoice.counterparty).join('、')}费用`,
      status: 'posted',
      source: 'invoice',
      templateName: first.templateName,
      invoiceIds: group.map((invoice) => invoice.id),
      entries: buildEntries(group, id),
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

