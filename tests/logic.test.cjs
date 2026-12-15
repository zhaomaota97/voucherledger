/**
 * 逻辑断言集合。全部基于纯函数 + 合成数据，不依赖浏览器/服务/真实数据。
 */

const path = require('path');

let failures = 0;
let total = 0;

function check(label, condition, extra) {
  total += 1;
  if (condition) {
    console.log(`  ✓ ${label}${extra ? '  ' + extra : ''}`);
  } else {
    failures += 1;
    console.error(`  ✗ ${label}${extra ? '  ' + extra : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

// ---------------------------------------------------------------------------
// 合成数据
// ---------------------------------------------------------------------------
const openingRows = (entries) =>
  Object.entries(entries).map(([code, value]) => ({
    code,
    name: code,
    debit: value.debit || 0,
    credit: value.credit || 0,
  }));

const makeOpening = () =>
  openingRows({
    '1002': { debit: 100000 },
    '4001': { credit: 100000 },
  });

const entry = (code, name, debit, credit) => ({
  id: `${code}-${Math.random().toString(16).slice(2, 8)}`,
  summary: '',
  accountCode: code,
  accountName: name,
  debit,
  credit,
});

const voucher = (number, source, entries, templateName = '测试模板') => ({
  id: number,
  number,
  date: '2026-11-30',
  summary: `摘要 ${number}`,
  status: 'posted',
  source,
  templateName,
  invoiceIds: [],
  entries,
  createdAt: '',
});

const makeVouchers = () => [
  voucher('记-202611-001', 'invoice', [
    entry('1122', '应收账款', 10600, 0),
    entry('6001', '主营业务收入', 0, 10000),
    entry('22210105', '应交税费—销项税额', 0, 600),
  ]),
  voucher('记-202611-002', 'invoice', [
    entry('6602', '管理费用', 3000, 0),
    entry('1002', '银行存款', 0, 3000),
  ]),
  voucher('记-202611-003', 'invoice', [
    entry('1002', '银行存款', 10600, 0),
    entry('1122', '应收账款', 0, 10600),
  ]),
];

const invoice = (number, templateName, total) => ({
  id: `inv-${number}`,
  number,
  date: '2026-11-10',
  type: '电子发票',
  direction: 'input',
  counterparty: '供应商',
  amount: Math.round((total / 1.06) * 100) / 100,
  tax: Math.round((total - total / 1.06) * 100) / 100,
  total,
  taxRate: 0.06,
  lines: [],
  status: templateName.startsWith('待确认') ? 'needs_review' : 'pending',
  templateName,
});

// ---------------------------------------------------------------------------
// 测试集合
// ---------------------------------------------------------------------------
function runAll(buildDir) {
  const load = (name) => require(path.join(buildDir, name));
  const period = load('period.js');
  const opening = load('opening.js');
  const closing = load('closing.js');
  const accounts = load('accounts.js');
  const invoiceRows = load('invoiceRows.js');
  const utils = load('utils.js');
  const importPlan = load('importPlan.js');
  const exportMod = load('export.js');
  const statements = load('statements.js');
  const cashflow = load('cashflow.js');
  const statementExport = load('statementExport.js');

  // ---------------- 期间 ----------------
  section('期间');
  check('解析 2026年11月', period.parsePeriod('2026年11月').key === '2026-11');
  check('解析 202611', period.parsePeriod('202611').key === '2026-11');
  check('12 月翻到次年 1 月', period.nextPeriod('2026年12月').label === '2027年1月');
  check('1 月回到上年 12 月', period.prevPeriod('2026年1月').label === '2025年12月');

  const rawData = {
    invoices: [invoice('A', '进项费用—办公用品', 1060), { ...invoice('B', 'x', 1060), date: '2026-12-01' }],
    vouchers: makeVouchers(),
  };
  const sliced = period.slicePeriod(rawData, '2026-11');
  check('切片只保留本期凭证', sliced.vouchers.length === 3, `${sliced.vouchers.length} 张`);
  check('切片只保留本期发票', sliced.invoices.length === 1, `${sliced.invoices.length} 张`);
  const merged = period.mergePeriod(rawData, { ...sliced, vouchers: [...sliced.vouchers] }, '2026-11');
  check('合并后其他期间保留', merged.invoices.length === 2, `${merged.invoices.length} 张`);
  check(
    '期间列表倒序',
    period.listPeriods(rawData.vouchers, rawData.invoices).join(',') === '2026-12,2026-11'
  );

  // ---------------- 期初 ----------------
  section('期初');
  const legacy = { opening: openingRows({ '1002': { debit: 5 } }) };
  check('旧字段回落', opening.resolveOpening(legacy, '2026-11')[0].debit === 5);
  const storedOpening = { openings: { '2026-12': openingRows({ '1002': { debit: 9 } }) } };
  check('按期间取', opening.resolveOpening(storedOpening, '2026-12')[0].debit === 9);
  check(
    '没存过的期间给空期初',
    opening.resolveOpening(storedOpening, '2027-01').every((row) => !row.debit && !row.credit)
  );
  const endingRows = [
    { code: '1002', name: '银行存款', endingDebit: 120, endingCredit: 0 },
    { code: '4001', name: '实收资本', endingDebit: 0, endingCredit: 120 },
    { code: '6001', name: '主营业务收入', endingDebit: 0, endingCredit: 0 },
  ];
  const nextOpening = opening.openingFromEnding(endingRows);
  check('跳过零余额科目', nextOpening.length === 2, `${nextOpening.length} 行`);
  check('结转后试算平衡', opening.openingTotals(nextOpening).balanced);

  // ---------------- 结转 ----------------
  section('结转');
  const vouchers = makeVouchers();
  const plan = closing.buildClosingPlan(vouchers);
  check('销项 600 → 应交增值税 600', Math.abs(plan[0].amount - 600) < 0.005, String(plan[0].amount));
  check('附加税 = 600 × 12% × 50% = 36', Math.abs(plan[1].amount - 36) < 0.005, String(plan[1].amount));
  check('利润总额 = 10000 − 3000 − 36 = 6964', Math.abs(plan[2].amount - 6964) < 0.005, String(plan[2].amount));
  check('所得税 = 6964 × 5%（小型微利）= 348.2', Math.abs(plan[3].amount - 348.2) < 0.005, String(plan[3].amount));

  const closingVouchers = closing.buildClosingVouchers(vouchers, plan);
  check('生成 5 张结转凭证', closingVouchers.length === 5, `${closingVouchers.length} 张`);
  check(
    '每张结转凭证借贷平衡',
    closingVouchers.every((item) => {
      const debit = item.entries.reduce((sum, e) => sum + e.debit, 0);
      const credit = item.entries.reduce((sum, e) => sum + e.credit, 0);
      return Math.abs(debit - credit) < 0.005;
    })
  );
  check('结转损益凭证把收入结平', (() => {
    const target = closingVouchers.find((item) => item.templateName.includes('结转损益') && !item.templateName.includes('再'));
    return target && target.entries.some((e) => e.accountCode === '6001' && e.debit === 10000);
  })());

  const locked = [...vouchers, ...closingVouchers];
  check('结转后期间锁定', closing.isPeriodLocked(locked));
  check('反结账解除锁定', !closing.isPeriodLocked(closing.removeClosingVouchers(locked)));
  check(
    '重算幂等',
    closing.buildClosingVouchers(closing.removeClosingVouchers(locked), plan).length === closingVouchers.length
  );

  // ---------------- 报表 ----------------
  section('报表');
  const trial = statements.computeTrialBalance(vouchers, makeOpening());
  const trialDebit = trial.reduce((sum, row) => sum + row.debit, 0);
  const trialCredit = trial.reduce((sum, row) => sum + row.credit, 0);
  check('科目余额表本期借贷相等', Math.abs(trialDebit - trialCredit) < 0.005);

  const sheet = statements.computeBalanceSheet(vouchers, makeOpening());
  // 资产负债表把「本年利润（未结转损益）」并入权益，因此未结转时也应平衡
  check('未结转损益时资产负债表也平衡', sheet.balanced, `差额 ${sheet.unbalancedBy}`);
  check('未结转时差额为 0', Math.abs(sheet.unbalancedBy) < 0.005, String(sheet.unbalancedBy));
  check('结转后资产负债表勾稽', (() => {
    const closingForTest = statements.computeBalanceSheet(
      [...vouchers, ...closing.buildClosingVouchers(vouchers, closing.buildClosingPlan(vouchers))],
      makeOpening()
    );
    return closingForTest.balanced;
  })(), '结转后应平衡');

  const income = statements.computeIncome(vouchers);
  check('营业收入 10000', Math.abs(income.revenue - 10000) < 0.005, String(income.revenue));
  check('净利润 7000', Math.abs(income.netProfit - 7000) < 0.005, String(income.netProfit));

  const cashRows = cashflow.buildCashFlow(vouchers, makeOpening());
  const endCash = cashRows[cashRows.length - 1].current;
  const cashAsset = sheet.assets.find((row) => row.code === '1002').ending;
  check('现金流量期末 = 货币资金', Math.abs(endCash - cashAsset) < 0.005, `${endCash} vs ${cashAsset}`);

  // ---------------- 科目表 ----------------
  section('科目表');
  check('1002 → 资产/借', (() => {
    const got = accounts.inferCategory('1002');
    return got.category === 'asset' && got.direction === 'debit';
  })());
  check('2202 → 负债/贷', (() => {
    const got = accounts.inferCategory('2202');
    return got.category === 'liability' && got.direction === 'credit';
  })());
  check('6602 → 损益/借', (() => {
    const got = accounts.inferCategory('6602');
    return got.category === 'profit' && got.direction === 'debit';
  })());
  const std = accounts.defaultAccounts();
  check('标准科目 ≥ 40 个', std.length >= 40, `${std.length} 个`);
  check('标准科目无重复编码', new Set(std.map((row) => row.code)).size === std.length);
  check('重复编码报错', !!accounts.validateAccounts([
    { code: '1002', name: 'a', category: 'asset', direction: 'debit' },
    { code: '1002', name: 'b', category: 'asset', direction: 'debit' },
  ]));

  // ---------------- 发票解析 ----------------
  section('发票解析');
  const dirtyRows = [
    ['查询结果'],
    ['发票号码', '开票日期', '发票方向', '销方名称', '购方名称', '项目名称', '金额', '税额', '价税合计', '税率'],
    ['001', '2026/11/3', '销项', '本公司', '甲公司', '设计服务', '30,000.00', '1,800.00', '31,800.00', '6%'],
    ['001', '2026/11/3', '销项', '本公司', '甲公司', '顾问服务', '50,000.00', '3,000.00', '53,000.00', '6%'],
    ['002', '20261105', '进项', '乙公司', '本公司', '办公用品', '2,654.87', '345.13', '', '13'],
    ['合计', '', '', '', '', '', '82,654.87', '5,145.13', '', ''],
  ];
  const parsed = invoiceRows.parseInvoiceRows(dirtyRows, '本公司');
  check('表头前有标题行也能解析', parsed.length === 2, `${parsed.length} 张`);
  const merged1 = parsed.find((item) => item.number === '001');
  check('同号多行合并', merged1.lines.length === 2);
  check('合并金额累加', Math.abs(merged1.amount - 80000) < 0.005, String(merged1.amount));
  check('合计行跳过', !parsed.some((item) => item.number.includes('合计')));
  const single = parsed.find((item) => item.number === '002');
  check('8 位日期解析', single.date === '2026-11-05', single.date);
  check('整数税率解析', Math.abs(single.taxRate - 0.13) < 0.0001, String(single.taxRate));
  check('缺价税合计时补算', Math.abs(single.total - 3000) < 0.005, String(single.total));

  // ---- 真实税务导出文件特征（回归用）----
  // 数电票：发票号码列存在但为空，真号在「数电发票号码」
  const digitalRows = [
    ['序号', '发票号码', '数电发票号码', '销方名称', '购方名称', '开票日期', '货物或应税劳务名称', '金额', '税额', '价税合计', '税率'],
    ['1', '', '26212000001659068761', '沈阳鑫轩鸿农牧科技有限公司', '沈阳市于洪区靠谱信息咨询中心（个体工商户）', '2026-10-27 17:03:10', '*生产生活服务*代办费', '396.04', '3.96', '400.0', '1%'],
    ['2', '', '26212000001661593756', '沈阳知恒控股有限公司', '沈阳市于洪区靠谱信息咨询中心（个体工商户）', '2026-10-27 17:02:43', '*生产生活服务*代办费', '297.03', '2.97', '300.0', '1%'],
  ];
  const digitalParsed = invoiceRows.parseInvoiceRows(digitalRows, '沈阳市于洪区靠谱信息咨询中心（个体工商户）');
  check('数电票用「数电发票号码」取号', digitalParsed.length === 2, String(digitalParsed.length));
  check('取到的是 20 位真号', digitalParsed[0].number === '26212000001659068761', digitalParsed[0].number);
  check('购方是本公司 → 进项', digitalParsed.every((item) => item.direction === 'input'));
  check('带时分秒的日期截断', digitalParsed[0].date === '2026-10-27', digitalParsed[0].date);

  // 同地区同类公司名不能误判方向（真实文件里大量「沈阳市于…」的餐饮票）
  const sameAreaRows = [
    ['数电发票号码', '销方名称', '购方名称', '开票日期', '货物或应税劳务名称', '金额', '税额', '价税合计'],
    ['26212000001691635456', '沈阳市于洪区聚鑫凉皮快餐店', '沈阳市于洪区靠谱信息咨询中心（个体工商户）', '2026-10-31', '*生产生活服务*快餐', '9.8', '0', '9.8'],
    ['26212000001699999999', '沈阳市于洪区靠谱信息咨询中心（个体工商户）', '沈阳某客户有限公司', '2026-10-30', '*生产生活服务*代办费', '100', '1', '101'],
  ];
  const sameArea = invoiceRows.parseInvoiceRows(sameAreaRows, '沈阳市于洪区靠谱信息咨询中心（个体工商户）');
  check('销方同名片段不误判为销项', sameArea.find((i) => i.number.endsWith('5456')).direction === 'input');
  check('销方是本公司 → 销项', sameArea.find((i) => i.number.endsWith('9999')).direction === 'output');

  // 模板推断：真实票面项目名不能落到「待确认」
  const templateCases = [
    ['*运输服务*铁路电子客票', '进项费用—差旅费'],
    ['*住宿服务*住宿费', '进项费用—差旅费'],
    ['*运输服务*客运服务费', '进项费用—差旅费'],
    ['*餐饮服务*餐费', '进项费用—业务招待费'],
    ['*信息技术服务*云服务费', '进项费用—云服务'],
    ['*办公用品*打印纸', '进项费用—办公用品'],
    ['*物流辅助服务*快递费', '进项费用—运费'],
  ];
  templateCases.forEach(([description, expected]) => {
    const got = utils.inferInvoiceTemplate('input', description);
    check(`模板推断 ${description} → ${expected}`, got === expected, got);
  });
  const anyReview = ['*运输服务*铁路电子客票', '*住宿服务*住宿费', '*餐饮服务*餐费', '*办公用品*打印纸']
    .map((d) => utils.inferInvoiceTemplate('input', d))
    .filter((name) => name.startsWith('待确认'));
  check('常见票据不再落到待确认', anyReview.length === 0, anyReview.join(','));

  // ---------------- 导入计划 ----------------
  section('导入计划');
  const existing = { invoices: [invoice('001', '进项费用—办公用品', 1060)], vouchers: [] };
  const planInput = [
    invoice('001', '进项费用—办公用品', 1060),
    invoice('002', '进项费用—云服务', 10600),
    invoice('003', '待确认—差旅服务', 530),
  ];
  const importPlanResult = importPlan.buildImportPlan('f.xlsx', planInput, existing);
  check('去重后新增 2 张', importPlanResult.fresh.length === 2);
  check('重复 1 张', importPlanResult.duplicates === 1);
  check('需确认 1 张', importPlanResult.needsReview.length === 1);
  check('生成 1 张凭证', importPlanResult.vouchers.length === 1);
  const committed = importPlan.commitImportPlan(existing, importPlanResult);
  check('提交后发票 3 张', committed.invoices.length === 3);
  const generated = committed.invoices.find((item) => item.number === '002');
  check('命中发票变已生成并绑凭证', generated.status === 'generated' && !!generated.voucherId);
  check('需确认发票保持原状态', committed.invoices.find((item) => item.number === '003').status === 'needs_review');

  // ---------------- 导出 ----------------
  section('导出');
  const csv = exportMod.toCsv(['a', 'b'], [['x,y', 'z"q']]);
  check('逗号转义', csv.includes('"x,y"'));
  check('引号转义', csv.includes('"z""q"'));
  const allLedger = exportMod.buildAllLedgerCsv(
    [{ id: 'e1', name: '甲公司', shortName: '甲', taxNo: '', period: '2026年11月', standard: '小企业会计准则' }],
    { e1: { vouchers: vouchers.slice(0, 1) } }
  );
  check('全部台账含客户列', allLedger.rows[0][0] === '甲公司');
  check('全部台账行数 = 分录数', allLedger.rows.length === 3, `${allLedger.rows.length} 行`);

  const statementOutputs = statementExport.buildAllStatementExports(
    [{ id: 'e1', name: '甲公司', shortName: '甲', taxNo: '', period: '2026年11月', standard: '小企业会计准则' }],
    { e1: { invoices: [], vouchers, openings: { '2026-11': makeOpening() } } }
  );
  check('产出 4 张报表', statementOutputs.length === 4, statementOutputs.map((item) => item.title).join('/'));
  const balanceExport = statementOutputs.find((item) => item.key === 'balance');
  check('报表导出含合计行', balanceExport.rows.some((row) => row[2] === '资产合计'));

  // ---------------- 期初导入 ----------------
  section('期初导入');
  const openingImport = load('openingImport.js');
  const openingTable = [
    ['期初余额导入表'],
    ['科目编码', '科目名称', '期初借方', '期初贷方'],
    ['1002', '银行存款', '￥743,512.00', ''],
    ['2202', '应付账款', '', '82,300.00'],
    ['4001', '实收资本', '', '661,212.00'],
    ['', '这一行没有编码', '100', ''],
    ['6001', '主营业务收入', '', ''],
  ];
  const parsedOpening = openingImport.parseOpeningRows(openingTable);
  check('解析出 3 个有余额的科目', parsedOpening.rows.length === 3, `${parsedOpening.rows.length} 个`);
  check('跳过无编码行', parsedOpening.skipped === 1, `${parsedOpening.skipped} 行`);
  check('千分位与货币符号解析', Math.abs(parsedOpening.rows[0].debit - 743512) < 0.005, String(parsedOpening.rows[0].debit));
  check('导入后借贷平衡', Math.abs(parsedOpening.debit - parsedOpening.credit) < 0.005,
    `${parsedOpening.debit} / ${parsedOpening.credit}`);

  const aliasTable = [
    ['科目代码', '借方余额', '贷方余额'],
    ['1002', '1000', ''],
    ['2001', '', '1000'],
  ];
  const aliasParsed = openingImport.parseOpeningRows(aliasTable);
  check('列名别名可用', aliasParsed.rows.length === 2 && aliasParsed.rows[0].code === '1002');

  const mergedOpening = openingImport.mergeOpeningRows(
    [
      { code: '1002', name: '旧名称', debit: 1, credit: 0 },
      { code: '9999', name: '保持不动', debit: 5, credit: 0 },
    ],
    [{ code: '1002', name: '银行存款', debit: 2, credit: 0 }]
  );
  check('导入按编码覆盖', mergedOpening.find((row) => row.code === '1002').debit === 2);
  check('未出现的科目保留', mergedOpening.some((row) => row.code === '9999'));

  let openingThrow = false;
  try {
    openingImport.parseOpeningRows([['随便', '什么'], ['1', '2']]);
  } catch (error) {
    openingThrow = /表头/.test(String(error));
  }
  check('无表头时报错', openingThrow);

  // ---------------- 多级科目汇总 ----------------
  section('多级科目汇总');
  // 明细科目 1002001/1002002 应汇总到 1002；22210101 汇总到 2221
  const multiVouchers = [
    voucher('记-M-001', 'manual', [
      entry('1002001', '银行存款_基本户', 1000, 0),
      entry('1002002', '银行存款_一般户', 500, 0),
      entry('6001001', '主营业务收入_服务', 0, 1500),
    ]),
  ];
  const multiTrial = statements.computeTrialBalance(multiVouchers, []);
  const rolled = statements.aggregateTrialByLevel(multiTrial, 1);
  const r1002 = rolled.find((row) => row.code === '1002');
  check('1002 汇总下级两户 = 1500', r1002 && Math.abs(r1002.debit - 1500) < 0.005, r1002 ? String(r1002.debit) : 'missing');
  check('1002 名称取上级科目名', r1002 && r1002.name === '银行存款', r1002 ? r1002.name : '');
  const r6001 = rolled.find((row) => row.code === '6001');
  check('6001 汇总下级 = 1500 贷方', r6001 && Math.abs(r6001.credit - 1500) < 0.005, r6001 ? String(r6001.credit) : 'missing');
  check('一级汇总后科目数变少', rolled.length < multiTrial.length, `${rolled.length} < ${multiTrial.length}`);

  // 汇总后总额守恒
  const beforeTotal = multiTrial.reduce((s, row) => s + row.debit - row.credit, 0);
  const afterTotal = rolled.reduce((s, row) => s + row.debit - row.credit, 0);
  check('汇总前后净额守恒', Math.abs(beforeTotal - afterTotal) < 0.005, `${beforeTotal} vs ${afterTotal}`);

  // 上级科目自身也有发生额时不能被吞掉
  const selfVouchers = [
    voucher('记-M-002', 'manual', [
      entry('1002', '银行存款_本科目', 300, 0),
      entry('1002001', '银行存款_基本户', 200, 0),
      entry('6001', '主营业务收入', 0, 500),
    ]),
  ];
  const selfRolled = statements.aggregateTrialByLevel(statements.computeTrialBalance(selfVouchers, []), 1);
  const selfRow = selfRolled.find((row) => row.code === '1002');
  check('上级自身 + 下级一起汇总 = 500', selfRow && Math.abs(selfRow.debit - 500) < 0.005, selfRow ? String(selfRow.debit) : 'missing');

  // 二级级次只汇总到 7 位
  const level2 = statements.aggregateTrialByLevel(multiTrial, 2);
  check('二级级次保留 7 位编码', level2.every((row) => row.code.length <= 7 || !/^\d+$/.test(row.code)));

  // ---------------- 科目类别驱动报表（5xxx 老准则科目体系） ----------------
  section('科目类别驱动报表');
  const legacyAccounts = [
    { code: '1001', name: '库存现金', category: 'asset', direction: 'debit', enabled: true },
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2202', name: '应付账款', category: 'liability', direction: 'credit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '4001', name: '实收资本', category: 'equity', direction: 'credit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '5701', name: '所得税', category: 'profit', direction: 'debit', enabled: true },
  ];
  const legacyOpening = [
    { code: '1002', name: '银行存款', debit: 10000, credit: 0 },
    { code: '4001', name: '实收资本', debit: 0, credit: 10000 },
  ];
  const legacyVouchers = [
    voucher('记-L-001', 'manual', [
      entry('1002', '银行存款', 5000, 0),
      entry('5001', '主营业务收入', 0, 5000),
    ]),
    voucher('记-L-002', 'manual', [
      entry('5602', '管理费用', 1200, 0),
      entry('1002', '银行存款', 0, 1200),
    ]),
  ];

  const legacyIncome = statements.computeIncomeByAccounts(legacyVouchers, legacyAccounts);
  check('5xxx 营业收入识别', Math.abs(legacyIncome.revenue - 5000) < 0.005, String(legacyIncome.revenue));
  check('5xxx 管理费用识别', Math.abs(legacyIncome.admin - 1200) < 0.005, String(legacyIncome.admin));
  check('5xxx 利润总额 = 3800', Math.abs(legacyIncome.profitBeforeTax - 3800) < 0.005, String(legacyIncome.profitBeforeTax));

  const legacySheet = statements.computeBalanceSheetByAccounts(legacyVouchers, legacyOpening, legacyAccounts);
  check('资产合计 = 13800', Math.abs(legacySheet.assetTotal - 13800) < 0.005, String(legacySheet.assetTotal));
  check('5xxx 未结转时也平衡', legacySheet.balanced === true, `差额 ${legacySheet.unbalancedBy}`);
  check('5xxx 未结转差额为 0', Math.abs(legacySheet.unbalancedBy) < 0.005, String(legacySheet.unbalancedBy));

  // 结转后应当自动平衡
  const legacyClosing = [
    ...legacyVouchers,
    voucher('记-L-003', 'closing', [
      entry('5001', '主营业务收入', 5000, 0),
      entry('5602', '管理费用', 0, 1200),
      entry('3103', '本年利润', 0, 3800),
    ], '结转本期损益'),
  ];
  const closedSheet = statements.computeBalanceSheetByAccounts(legacyClosing, legacyOpening, legacyAccounts);
  check('结转后资产负债表平衡', closedSheet.balanced, `差额 ${closedSheet.unbalancedBy}`);
  check('结转后权益含本年利润 3800', closedSheet.equity.some((row) => row.code === '3103' && Math.abs(row.ending - 3800) < 0.005));

  // 期初列正确回填
  const openingRow = legacySheet.assets.find((row) => row.code === '1002');
  check('期初列回填', openingRow && Math.abs(openingRow.opening - 10000) < 0.005, openingRow ? String(openingRow.opening) : 'missing');

  // ---------------- 外部账套导入（金蝶格式） ----------------
  section('外部账套导入');
  const migrate = load('kingdeeImport.js');

  const kdVoucherRows = [
    ['日期', '凭证字', '凭证号', '附件数', '分录序号', '摘要', '科目代码', '科目名称', '借方金额', '贷方金额', '币别'],
    ['2026-10-31', '记', '1', '2', '1', '收客户款', '1002001', '银行存款_基本户', '4000', '', 'RMB'],
    ['2026-10-31', '记', '1', '2', '2', '收客户款', '1122035', '应收账款_某客户', '', '4000', 'RMB'],
    ['2026-10-31', '记', '2', '0', '1', '计提工资', '5602001', '管理费用_工资', '5000', '', 'RMB'],
    ['2026-10-31', '记', '2', '0', '2', '计提工资', '2211001', '应付职工薪酬_工资', '', '5000', 'RMB'],
    ['合计', '', '', '', '', '', '', '', '9000', '9000', ''],
    ['2026-11-05', '记', '1', '0', '1', '付房租', '5602', '管理费用', '3000', '', 'RMB'],
    ['2026-11-05', '记', '1', '0', '2', '付房租', '1002', '银行存款', '', '3000', 'RMB'],
  ];
  const vResult = migrate.parseKingdeeVouchers(kdVoucherRows);
  check('按凭证号合并：3 张', vResult.vouchers.length === 3, String(vResult.vouchers.length));
  check('分录数 6 条', vResult.lines === 6, String(vResult.lines));
  check('合计行被跳过', vResult.skipped >= 1, String(vResult.skipped));
  check('无不平凭证', vResult.unbalanced.length === 0, vResult.unbalanced.join(','));
  check('识别 2 个期间', vResult.periods.join(',') === '2026-10,2026-11', vResult.periods.join(','));
  check('凭证号规范化', vResult.vouchers[0].number === '记-202610-001', vResult.vouchers[0].number);
  check('摘要取首行', vResult.vouchers[0].summary === '收客户款');

  // 不平衡凭证要被识别出来
  const badRows = [
    ['日期', '凭证号', '摘要', '科目代码', '借方金额', '贷方金额'],
    ['2026-10-31', '9', '不平', '1001', '100', '80'],
  ];
  const badResult = migrate.parseKingdeeVouchers(badRows);
  check('识别借贷不平', badResult.unbalanced.length === 1, badResult.unbalanced.join(','));

  // 科目表解析 + 类别推断
  const kdAccounts = migrate.parseKingdeeAccounts([
    ['科目编码', '科目名称', '类别', '方向'],
    ['1001', '库存现金', '资产', '借'],
    ['2202', '应付账款', '负债', '贷'],
    ['5001', '主营业务收入', '损益', '贷'],
    ['5602', '管理费用', '损益', '借'],
    ['1122001', '应收账款_某客户', '', ''],
  ]);
  check('科目解析 5 个', kdAccounts.length === 5, String(kdAccounts.length));
  check('5xxx 收入为贷方', kdAccounts.find((a) => a.code === '5001').direction === 'credit');
  check('缺类别时按编码推断', kdAccounts.find((a) => a.code === '1122001').category === 'asset');
  check('明细科目带上级与级次',
    kdAccounts.find((a) => a.code === '1122001').level === 2 &&
      kdAccounts.find((a) => a.code === '1122001').parent === '1122');

  // 只给凭证时反推科目表
  const derived = migrate.deriveAccountsFromVouchers(vResult.vouchers);
  check('从凭证反推科目', derived.length >= 5, String(derived.length));
  check('反推包含明细科目', derived.some((a) => a.code === '1002001'));

  // 期初解析（含负数与方向列）
  const openingOut = migrate.parseKingdeeOpening([
    ['科目编码', '科目名称', '方向', '期初余额'],
    ['1001', '库存现金', '借', '47068.93'],
    ['2221', '应交税费', '贷', '850.93'],
    ['1122', '应收账款', '', '-11650.00'],
  ]);
  check('期初解析 3 行', openingOut.rows.length === 3, String(openingOut.rows.length));
  check('按方向拆借贷', openingOut.rows.find((r) => r.code === '2221').credit === 850.93);
  check('负余额自动转方向', openingOut.rows.find((r) => r.code === '1122').credit === 11650);
  check('期初合计', openingOut.debit === 47068.93 && openingOut.credit === 12500.93,
    `${openingOut.debit}/${openingOut.credit}`);

  // 迁移计划：只给凭证
  const plan1 = migrate.buildMigrationPlan({ voucherRows: kdVoucherRows });
  check('计划：凭证 3 张', plan1.vouchers.length === 3);
  check('计划：科目自动反推', plan1.accountsDerived === true);
  check('计划：未提供期初有提示', plan1.issues.some((x) => /期初/.test(x)));

  // ---------------- 银行对账 ----------------
  section('银行对账');
  const bank = load('bankStatement.js');

  // 真实结构：首行节标记，第二行才是表头，日期倒序
  const bankRows = [
    ['[HISTORYDETAIL]'],
    ['交易时间', '借贷标志', '对方单位', '转入金额', '转出金额', '余额', '摘要', '附言'],
    ['2026-10-31 19:02:05', '贷', '沈阳滕康曾刘建筑规划设计有限公司', '1,200.00', '', '13,202.98', '往来款', '往来款'],
    ['2026-10-30 15:56:57', '贷', '沈阳品金馨服饰有限公司', '7,800.00', '', '12,002.98', '咨询费', '咨询费'],
    ['2026-10-26 10:00:00', '借', '待报解预算收入', '', '2,054.72', '4,202.98', '缴税', ''],
    ['2026-10-26 10:00:01', '借', '待报解预算收入', '', '1,000.00', '3,202.98', '缴税', ''],
  ];
  const parsedBank = bank.parseBankStatement(bankRows);
  check('跳过节标记并解析 4 笔', parsedBank.length === 4, String(parsedBank.length));
  check('金额去千分位', parsedBank.find((t) => t.amount === 1200) !== undefined);
  check('借贷标志转方向', parsedBank.filter((t) => t.direction === 'out').length === 2);
  check('按日期升序排列', parsedBank[0].date === '2026-10-26' && parsedBank[parsedBank.length - 1].date === '2026-10-31');
  check('期末余额取最新一笔', (() => {
    const withBal = parsedBank.filter((t) => typeof t.balance === 'number');
    return withBal[withBal.length - 1].balance === 13202.98;
  })(), String(parsedBank[parsedBank.length - 1].balance));

  // 匹配：金额命中（注意把凭证日期放到 10 月，跨月会超出匹配窗口）
  const octVoucher = (number, entries, templateName) => ({
    ...voucher(number, 'manual', entries, templateName),
    date: '2026-10-30',
  });
  const bankVouchers = [
    octVoucher('记-B-001', [entry('1002', '银行存款', 1200, 0), entry('1122', '应收账款', 0, 1200)]),
    octVoucher('记-B-002', [entry('1002', '银行存款', 7800, 0), entry('1122', '应收账款', 0, 7800)]),
    octVoucher('记-B-003', [
      entry('6602', '管理费用', 3054.72, 0),
      entry('1002', '银行存款', 0, 3054.72),
    ]),
  ];
  const bankResult = bank.matchBankTransactions(parsedBank, bankVouchers);
  check('金额匹配 2 笔', bankResult.matched.filter((m) => m.matchType === 'amount').length >= 2,
    String(bankResult.matched.length));
  check('同日多笔合并成一张凭证也能匹配', bankResult.matched.some((m) => m.voucherNumber === '记-B-003' && m.amount === 2054.72));
  check('全部流水都有凭证', bankResult.bankOnly.length === 0, String(bankResult.bankOnly.length));
  check('账面全部被匹配', bankResult.bookOnly.length === 0, bankResult.bookOnly.join(','));

  // 只按对方单位匹配（金额被合并，摘要里写了对方单位）
  const nameMatchVouchers = [
    {
      ...octVoucher('记-B-010', [entry('1002', '银行存款', 999, 0), entry('1122', '应收账款', 0, 999)]),
      summary: '收客户款/沈阳品金馨服饰有限公司2026-10-30',
    },
  ];
  const nameResult = bank.matchBankTransactions(
    [parsedBank.find((t) => t.counterparty.includes('品金馨'))],
    nameMatchVouchers
  );
  check('按对方单位兜底匹配', nameResult.matched.length === 1 && nameResult.matched[0].matchType === 'counterparty',
    JSON.stringify(nameResult.matched.map((m) => m.matchType)));

  // 现金科目不参与银行对账
  const cashVoucher = [
    voucher('记-B-020', 'manual', [entry('1001', '库存现金', 500, 0), entry('1122', '应收账款', 0, 500)]),
  ];
  const cashResult = bank.matchBankTransactions([], cashVoucher);
  check('现金凭证不计入银行对账', cashResult.bookOnly.length === 0, cashResult.bookOnly.join(','));

  // ---------------- 凭证附件 ----------------
  section('凭证附件');
  const att = load('attachments.js');
  check('图片与 PDF 可作附件', att.isSupportedAttachment({ type: 'image/png', name: 'a.png' }) &&
    att.isSupportedAttachment({ type: 'application/pdf', name: 'a.pdf' }));
  check('拒绝 exe', !att.isSupportedAttachment({ type: 'application/x-msdownload', name: 'a.exe' }));
  check('按扩展名兜底识别', att.isSupportedAttachment({ type: '', name: 'invoice.JPG' }));
  check('体积格式化', att.formatBytes(0) === '0 B' && att.formatBytes(2048) === '2 KB' && att.formatBytes(3 * 1024 * 1024) === '3.00 MB',
    `${att.formatBytes(2048)} / ${att.formatBytes(3 * 1024 * 1024)}`);

  const madeAttachment = att.makeAttachment({ name: 'x.png', mime: 'image/png', size: 100, dataUrl: 'data:image/png;base64,AAA' });
  check('附件带 id 与上传时间', Boolean(madeAttachment.id) && Boolean(madeAttachment.uploadedAt));
  check('图片可内联预览', att.isImageAttachment(madeAttachment));
  check('PDF 不内联预览', !att.isImageAttachment({ ...madeAttachment, name: 'a.pdf', mime: 'application/pdf' }));

  const budgetVouchers = [
    { attachments: [{ size: 1000 }, { size: 2000 }] },
    { attachments: [{ size: 500 }] },
    {},
  ];
  check('附件总量统计', att.totalAttachmentBytes(budgetVouchers) === 3500, String(att.totalAttachmentBytes(budgetVouchers)));
  check('无附件凭证不报错', att.totalAttachmentBytes([{}]) === 0);

  // 追加凭证到现有账套
  const existingScope = {
    vouchers: [voucher('记-K-001', 'manual', [entry('1002', '银行存款', 100, 0), entry('1001', '库存现金', 0, 100)])],
    accounts: [{ code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true }],
  };
  const appendRows = [
    ['日期', '凭证号', '摘要', '科目代码', '科目名称', '借方金额', '贷方金额'],
    ['2026-10-05', '1', '收到货款', '1002', '银行存款', '500', ''],
    ['2026-10-05', '1', '收到货款', '1122', '应收账款', '', '500'],
    ['2026-10-06', '2', '付服务费', '6602', '管理费用', '300', ''],
    ['2026-10-06', '2', '付服务费', '1002', '银行存款', '', '300'],
  ];
  const appendPlan = migrate.buildVoucherAppendPlan(appendRows, existingScope);
  check('追加：新增 2 张', appendPlan.fresh.length === 2, String(appendPlan.fresh.length));
  check('追加：分录 4 条', appendPlan.lines === 4, String(appendPlan.lines));
  check('追加：识别期间', appendPlan.periods.join(',') === '2026-10', appendPlan.periods.join(','));
  check('追加：缺失科目被找出（1122/6602）', appendPlan.missingAccounts.length === 2,
    appendPlan.missingAccounts.map((a) => a.code).join(','));
  check('追加：缺失科目带类别推断',
    appendPlan.missingAccounts.find((a) => a.code === '1122').category === 'asset' &&
      appendPlan.missingAccounts.find((a) => a.code === '6602').category === 'profit');
  check('追加：不存在的科目不算缺失（1002）', !appendPlan.missingAccounts.some((a) => a.code === '1002'));

  // 重复凭证号应被跳过（凭证号会被规范成「记-202610-001」这种格式）
  const dupScope = {
    vouchers: [voucher('记-202610-001', 'manual', [entry('1002', '银行存款', 100, 0), entry('1001', '库存现金', 0, 100)])],
    accounts: existingScope.accounts,
  };
  const dupPlan = migrate.buildVoucherAppendPlan(
    [
      ['日期', '凭证字', '凭证号', '摘要', '科目代码', '借方金额', '贷方金额'],
      ['2026-10-30', '记', '1', '重复', '1002', '100', ''],
      ['2026-10-30', '记', '1', '重复', '1001', '', '100'],
    ],
    dupScope
  );
  check('追加：重复凭证被跳过', dupPlan.empty && dupPlan.duplicates === 1, `${dupPlan.duplicates}`);

  // ---------------- 凭证装订封面 ----------------
  section('凭证装订封面');
  const cover = load('bindingCover.js');
  const coverEnterprise = {
    id: 'e1',
    name: '沈阳市于洪区靠谱信息咨询中心（个体工商户）',
    shortName: '靠谱信息',
    taxNo: '',
    period: '2026年10月',
    standard: '小企业会计准则',
  };
  const coverVouchers = [
    voucher('记-202610-002', 'manual', [entry('1002', '银行存款', 300, 0), entry('1122', '应收账款', 0, 300)]),
    voucher('记-202610-001', 'manual', [entry('1001', '库存现金', 200, 0), entry('1122', '应收账款', 0, 200)]),
  ];
  coverVouchers[1].date = '2026-10-05';
  coverVouchers[0].date = '2026-10-28';

  const coverInfo = cover.buildBindingCover(coverEnterprise, coverVouchers);
  check('封面单位名称', coverInfo.unitName === coverEnterprise.name);
  check('封面期间取账套期间', coverInfo.period === '2026年10月', coverInfo.period);
  check('封面日期范围', coverInfo.dateRange === '2026-10-05 至 2026-10-28', coverInfo.dateRange);
  check('封面凭证号范围', coverInfo.numberRange === '记-202610-001 至 记-202610-002', coverInfo.numberRange);
  check('封面张数', coverInfo.count === 2, String(coverInfo.count));
  check('封面金额合计 = 500', Math.abs(coverInfo.totalDebit - 500) < 0.005, String(coverInfo.totalDebit));
  check('封面大写金额', coverInfo.totalDebitChinese === '伍佰元整', coverInfo.totalDebitChinese);
  check('默认第一册共一册', coverInfo.volumeText === '第 1 册，共 1 册', coverInfo.volumeText);
  check('指定册号', cover.buildBindingCover(coverEnterprise, coverVouchers, { volumeNo: 2, volumeTotal: 3 }).volumeText === '第 2 册，共 3 册');
  check('附件张数统计', (() => {
    const withAttachment = { ...coverVouchers[0], attachments: [{ id: 'a1' }, { id: 'a2' }] };
    return cover.buildBindingCover(coverEnterprise, [withAttachment, coverVouchers[1]]).attachmentCount === 2;
  })());

  const emptyCover = cover.buildBindingCover(coverEnterprise, []);
  check('空凭证不抛错', emptyCover.count === 0 && emptyCover.dateRange === '—' && emptyCover.totalDebitChinese === '零元整',
    `${emptyCover.count}/${emptyCover.totalDebitChinese}`);

  // ---------------- 客户看账分享链接 ----------------
  section('看账分享链接');
  const share = load('shareLink.js');
  const link30 = share.createShareLink(30);
  check('令牌长度 ≥ 16', link30.token.length >= 16, String(link30.token.length));
  check('令牌只含易辨识字符', /^[a-z2-9]+$/.test(link30.token));
  check('两次生成不重复', share.createShareLink(30).token !== link30.token);
  check('30 天有效', share.isShareLinkValid(link30, new Date()));
  check('已过期失效', !share.isShareLinkValid(link30, new Date(Date.now() + 31 * 24 * 3600 * 1000)));
  check('长期有效不过期',
    share.isShareLinkValid(share.createShareLink(), new Date(Date.now() + 3650 * 24 * 3600 * 1000)));
  check('无令牌无效', !share.isShareLinkValid(undefined) && !share.isShareLinkValid({ token: '', createdAt: '' }));
  check('令牌过短无效', !share.isShareLinkValid({ token: 'abc', createdAt: '' }));

  check('有效期文案：长期', share.describeExpiry(share.createShareLink()) === '长期有效');
  check('有效期文案：剩余天数', /剩余 \d+ 天/.test(share.describeExpiry(link30)), share.describeExpiry(link30));
  check('有效期文案：已过期',
    share.describeExpiry(link30, new Date(Date.now() + 31 * 24 * 3600 * 1000)) === '已过期');
  check('未生成文案', share.describeExpiry(undefined) === '未生成');

  const url = share.buildPortalUrl('http://127.0.0.1:8787/', 'ent-1', 'abcdefghijklmnop');
  check('看账地址含账套与令牌',
    url === 'http://127.0.0.1:8787/portal?e=ent-1&t=abcdefghijklmnop', url);
  const parsedParams = share.readPortalParams('?e=ent-1&t=tok123');
  check('解析看账参数', parsedParams.enterpriseId === 'ent-1' && parsedParams.token === 'tok123');

  // ---------------- 结转损益口径（真实摘要写法） ----------------
  section('结转损益口径');
  // 真实财务软件的摘要是「结转本期损益」，不是连续的「结转损益」
  const revenueVoucher = voucher('记-C-001', 'manual', [
    entry('5001', '主营业务收入', 0, 10000),
    entry('1122', '应收账款', 10000, 0),
  ]);
  const closeVoucherLegacy = {
    ...voucher('记-C-002', 'closing', [
      entry('5001', '主营业务收入', 10000, 0),
      entry('3103', '本年利润', 0, 10000),
    ], '金蝶导入'),
    summary: '结转本期损益',
  };
  const legacyAccounts2 = [
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
  ];
  const incomeWithLegacyClosing = statements.computeIncomeByAccounts(
    [revenueVoucher, closeVoucherLegacy],
    legacyAccounts2
  );
  check('「结转本期损益」被识别为结转并排除', Math.abs(incomeWithLegacyClosing.revenue - 10000) < 0.005,
    String(incomeWithLegacyClosing.revenue));

  // 计提所得税属于真实费用，不能被当成结转排除
  const accrualVoucher = {
    ...voucher('记-C-003', 'closing', [
      entry('6801', '所得税费用', 500, 0),
      entry('2221', '应交税费', 0, 500),
    ], '金蝶导入'),
    summary: '计提所得税',
  };
  const accountsWithTax = [
    ...legacyAccounts2,
    { code: '6801', name: '所得税费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '2221', name: '应交税费', category: 'liability', direction: 'credit', enabled: true },
  ];
  const incomeWithTax = statements.computeIncomeByAccounts([revenueVoucher, accrualVoucher], accountsWithTax);
  check('「计提所得税」计入费用不被排除', Math.abs(incomeWithTax.incomeTax - 500) < 0.005, String(incomeWithTax.incomeTax));
  check('净利润 = 收入 − 所得税', Math.abs(incomeWithTax.netProfit - 9500) < 0.005, String(incomeWithTax.netProfit));

  // 营业外收入不能并入营业收入（真实账套里就踩过）
  const accountsWithNonOp = [
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5301', name: '营业外收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5711', name: '营业外支出', category: 'profit', direction: 'debit', enabled: true },
    { code: '5111', name: '投资收益', category: 'profit', direction: 'credit', enabled: true },
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
  ];
  const nonOpVouchers = [
    voucher('记-N-001', 'manual', [entry('1122', '应收账款', 10000, 0), entry('5001', '主营业务收入', 0, 10000)]),
    voucher('记-N-002', 'manual', [entry('1002', '银行存款', 470, 0), entry('5301', '营业外收入', 0, 470)]),
    voucher('记-N-003', 'manual', [entry('5711', '营业外支出', 100, 0), entry('1002', '银行存款', 0, 100)]),
    voucher('记-N-004', 'manual', [entry('1002', '银行存款', 300, 0), entry('5111', '投资收益', 0, 300)]),
  ];
  const nonOpIncome = statements.computeIncomeByAccounts(nonOpVouchers, accountsWithNonOp);
  check('营业收入不含营业外收入', Math.abs(nonOpIncome.revenue - 10000) < 0.005, String(nonOpIncome.revenue));
  check('利润总额含营业外收支与投资收益',
    Math.abs(nonOpIncome.profitBeforeTax - (10000 + 470 - 100 + 300)) < 0.005, String(nonOpIncome.profitBeforeTax));

  // ---------------- 对账报告（外部余额表比对） ----------------
  section('对账报告');
  const cmp = load('statementCompare.js');

  const externalRows = [
    ['科目余额表'],
    ['科目编码', '科目名称', '期初借方', '期初贷方', '本期借方', '本期贷方', '期末借方', '期末贷方'],
    ['1001', '库存现金', '47,068.93', '', '0.00', '40,500.00', '6,568.93', ''],
    ['1002', '银行存款', '13,202.98', '', '0.00', '0.00', '13,202.98', ''],
    ['2202', '应付账款', '0.00', '', '0.00', '0.00', '0.00', ''], // 对方列出的零余额科目
    ['合计', '', '50,550.83', '50,550.83', '81,000.00', '81,000.00', '50,550.83', '50,550.83'],
  ];
  const external = cmp.parseExternalTrialBalance(externalRows);
  check('解析外部余额表 3 个科目（合计行跳过）', external.length === 3, String(external.length));
  check('千分位金额解析', Math.abs(external[0].openingDebit - 47068.93) < 0.005, String(external[0].openingDebit));
  check('空单元格按 0 处理', external[0].openingCredit === 0);

  const mineTrial = [
    { code: '1001', name: '库存现金', openingDebit: 47068.93, openingCredit: 0, debit: 0, credit: 40500, endingDebit: 6568.93, endingCredit: 0 },
    { code: '1002', name: '银行存款', openingDebit: 13202.98, openingCredit: 0, debit: 0, credit: 0, endingDebit: 13202.98, endingCredit: 0 },
    { code: '9999', name: '我方独有科目', openingDebit: 0, openingCredit: 0, debit: 0, credit: 0, endingDebit: 0, endingCredit: 0 },
  ];
  const cmpResult = cmp.compareTrialBalance(mineTrial, external);
  check('完全一致时 consistent', cmpResult.consistent, `diffs=${cmpResult.diffs} onlyMine=${cmpResult.onlyMine} onlyTheirs=${cmpResult.onlyTheirs}`);
  check('对方零余额科目算一致（不算仅对方有）', cmpResult.onlyTheirs === 0, String(cmpResult.onlyTheirs));
  check('我方零余额科目也算一致', cmpResult.onlyMine === 0, String(cmpResult.onlyMine));

  // 真实差异要能识别出来
  const diffTrial = [
    { code: '1001', name: '库存现金', openingDebit: 47068.93, openingCredit: 0, debit: 100, credit: 40500, endingDebit: 6668.93, endingCredit: 0 },
  ];
  const diffResult = cmp.compareTrialBalance(diffTrial, external);
  check('本期发生额差异被识别', diffResult.diffs >= 1, String(diffResult.diffs));
  const diffRow = diffResult.rows.find((row) => row.code === '1001');
  check('差异金额正确', Math.abs(diffRow.debitDiff - 100) < 0.005 && Math.abs(diffRow.endingDiff - 100) < 0.005,
    `${diffRow.debitDiff}/${diffRow.endingDiff}`);

  // 我方多出的非零科目 → onlyMine
  const onlyMineResult = cmp.compareTrialBalance(
    [{ code: '8888', name: '多出科目', openingDebit: 0, openingCredit: 0, debit: 500, credit: 0, endingDebit: 500, endingCredit: 0 }],
    external
  );
  check('我方多出的非零科目被识别', onlyMineResult.onlyMine === 1, String(onlyMineResult.onlyMine));

  // ---------------- 结转引擎支持任意科目体系 ----------------
  section('结转支持任意科目体系');
  const legacyChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5403', name: '税金及附加', category: 'profit', direction: 'debit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '5701', name: '所得税费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '2221001', name: '应交税费—应交增值税（销项税额）', category: 'liability', direction: 'credit', enabled: true },
    { code: '2221002', name: '应交税费—应交增值税（进项税额）', category: 'liability', direction: 'debit', enabled: true },
    { code: '2221008', name: '应交税费—未交增值税', category: 'liability', direction: 'credit', enabled: true },
    { code: '2221009', name: '应交税费—城建税及教育费附加', category: 'liability', direction: 'credit', enabled: true },
  ];
  const legacyClosingVouchers = [
    voucher('记-L2-001', 'manual', [
      entry('1002', '银行存款', 10600, 0),
      entry('5001', '主营业务收入', 0, 10000),
      entry('2221001', '应交税费—应交增值税（销项税额）', 0, 600),
    ]),
    voucher('记-L2-002', 'manual', [
      entry('5602', '管理费用', 3000, 0),
      entry('1002', '银行存款', 0, 3000),
    ]),
  ];
  const legacyPlan = closing.buildClosingPlan(legacyClosingVouchers, legacyChart);
  check('5xxx 账套：结转账套收入科目取自实际分录',
    legacyPlan[2].lines.some((line) => line.accountCode === '5001'));
  check('5xxx 账套：本年利润按名称解析为 3103',
    legacyPlan[2].lines.some((line) => line.accountCode === '3103'));
  check('5xxx 账套：附加税对方科目为应交税费而非损益科目', (() => {
    const line = legacyPlan[1].lines.find((item) => item.credit > 0);
    return line && line.accountCode === '2221009';
  })(), JSON.stringify(legacyPlan[1].lines.map((l) => l.accountCode)));
  check('5xxx 账套：所得税用 5701', legacyPlan[3].lines.some((line) => line.accountCode === '5701'));

  const legacyClosingDocs = closing.buildClosingVouchers(legacyClosingVouchers, legacyPlan);
  check('5xxx 账套：结转账套生成 5 张凭证', legacyClosingDocs.length === 5, String(legacyClosingDocs.length));
  check('5xxx 账套：所有结转凭证借贷平衡', legacyClosingDocs.every((item) => {
    const debit = item.entries.reduce((sum, line) => sum + line.debit, 0);
    const credit = item.entries.reduce((sum, line) => sum + line.credit, 0);
    return Math.abs(debit - credit) < 0.005;
  }));

  // 不传科目表时保持原 6xxx 行为（向后兼容）
  const defaultPlan = closing.buildClosingPlan(legacyClosingVouchers);
  check('不传科目表时回落标准编码', defaultPlan[2].lines.some((line) => line.accountCode === '4103'));

  // ---------------- 12 月年结 ----------------
  section('12 月年结');
  const yearChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '5701', name: '所得税费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '3104', name: '利润分配—未分配利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '2221009', name: '应交税费—应交企业所得税', category: 'liability', direction: 'credit', enabled: true },
  ];
  // 期初本年利润贷方 80,000；12 月收入 10,000、费用 2,000、所得税 2,000 → 年末本年利润 86,000
  const yearOpening = [{ code: '3103', name: '本年利润', debit: 0, credit: 80000 }];
  const yearVouchers = [
    { ...voucher('记-Y-001', 'manual', [
      entry('1002', '银行存款', 10000, 0),
      entry('5001', '主营业务收入', 0, 10000),
    ]), date: '2026-12-31' },
    { ...voucher('记-Y-002', 'manual', [
      entry('5602', '管理费用', 2000, 0),
      entry('1002', '银行存款', 0, 2000),
    ]), date: '2026-12-31' },
  ];

  const decPlan = closing.buildClosingPlan(yearVouchers, yearChart, { opening: yearOpening, periodKey: '2026-12' });
  const yearEndStep = decPlan.find((step) => step.key === 'year-end');
  check('12 月多出年结步骤', Boolean(yearEndStep), `${decPlan.length} 步`);
  check('年结金额 = 期初 80,000 + 本年净利 7,600 = 87,600', yearEndStep && Math.abs(yearEndStep.amount - 87600) < 0.005,
    yearEndStep ? String(yearEndStep.amount) : 'missing');
  check('年结分录：借本年利润 / 贷利润分配', (() => {
    if (!yearEndStep) return false;
    const debitLine = yearEndStep.lines.find((line) => line.debit > 0);
    const creditLine = yearEndStep.lines.find((line) => line.credit > 0);
    return debitLine.accountCode === '3103' && creditLine.accountCode === '3104';
  })(), yearEndStep ? JSON.stringify(yearEndStep.lines.map((l) => `${l.accountCode}${l.debit}/${l.credit}`)) : '');

  const novPlan = closing.buildClosingPlan(yearVouchers, yearChart, { opening: yearOpening, periodKey: '2026-11' });
  check('非 12 月不生成年结', !novPlan.some((step) => step.key === 'year-end'), `${novPlan.length} 步`);

  // 亏损年份：本年利润为借方余额 → 反向结转到利润分配
  const lossPlan = closing.buildClosingPlan(
    [{ ...voucher('记-Y-003', 'manual', [
      entry('5602', '管理费用', 5000, 0),
      entry('1002', '银行存款', 0, 5000),
    ]), date: '2026-12-31' }],
    yearChart,
    { opening: [], periodKey: '2026-12' }
  );
  const lossStep = lossPlan.find((step) => step.key === 'year-end');
  check('亏损也生成年结', Boolean(lossStep));
  check('亏损方向：借利润分配 / 贷本年利润', (() => {
    if (!lossStep) return false;
    const debitLine = lossStep.lines.find((line) => line.debit > 0);
    const creditLine = lossStep.lines.find((line) => line.credit > 0);
    return debitLine.accountCode === '3104' && creditLine.accountCode === '3103';
  })());

  const decVouchersOut = closing.buildClosingVouchers(yearVouchers, decPlan);
  // 无增值税时第 1、2 步金额为 0 不会生成凭证，实际是：结转损益 / 计提所得税 / 再结转 / 年结
  check('12 月生成 4 张结转凭证（含年结）', decVouchersOut.length === 4, String(decVouchersOut.length));
  check('其中包含年结凭证', decVouchersOut.some((item) => item.templateName.includes('年结')), 
    decVouchersOut.map((item) => item.templateName).join(' | '));
  check('年结凭证借贷平衡', decVouchersOut.every((item) => {
    const debit = item.entries.reduce((sum, line) => sum + line.debit, 0);
    const credit = item.entries.reduce((sum, line) => sum + line.credit, 0);
    return Math.abs(debit - credit) < 0.005;
  }));

  // ---------------- 发票生成凭证支持任意科目体系 ----------------
  section('发票生成凭证（科目体系无关）');
  const invChart = [
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1122035', name: '应收账款_沈阳贵发经贸有限公司', category: 'asset', direction: 'debit', enabled: true },
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1002001', name: '银行存款_基本户', category: 'asset', direction: 'debit', enabled: true },
    { code: '2202', name: '应付账款', category: 'liability', direction: 'credit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '2221001', name: '应交税费_应交增值税_销项税额', category: 'liability', direction: 'credit', enabled: true },
    { code: '2221002', name: '应交税费_应交增值税_进项税额', category: 'liability', direction: 'debit', enabled: true },
  ];
  const salesInvoice = {
    id: 'inv-S1',
    number: '2621200000001',
    date: '2026-10-15',
    type: '数电发票',
    direction: 'output',
    counterparty: '沈阳贵发经贸有限公司',
    amount: 4000,
    tax: 40,
    total: 4040,
    taxRate: 0.01,
    lines: [{ id: 'l1', description: '代办费', amount: 4000, tax: 40, total: 4040, taxRate: 0.01 }],
    status: 'pending',
    templateName: '销项服务收入',
  };
  const invVouchers = utils.generateVouchers([salesInvoice], [], { accounts: invChart, periodKey: '2026-10' });
  check('生成 1 张凭证', invVouchers.length === 1, String(invVouchers.length));
  check('凭证日期取期间月末', invVouchers[0].date === '2026-10-31', invVouchers[0].date);
  check('凭证编号按期间生成', invVouchers[0].number === '记-202610-001', invVouchers[0].number);
  check('收入科目用 5001', invVouchers[0].entries.some((line) => line.accountCode === '5001'));
  check('销项税用 2221001', invVouchers[0].entries.some((line) => line.accountCode === '2221001'));
  check('应收账款优先取上级科目 1122（不取客户明细）',
    invVouchers[0].entries.some((line) => line.accountCode === '1122'), 
    invVouchers[0].entries.map((l) => l.accountCode).join(','));
  check('发票生成的凭证借贷平衡', (() => {
    const debit = invVouchers[0].entries.reduce((sum, line) => sum + line.debit, 0);
    const credit = invVouchers[0].entries.reduce((sum, line) => sum + line.credit, 0);
    return Math.abs(debit - credit) < 0.005;
  })());

  // 采购发票：借记费用、贷记应付/银行
  const purchaseInvoice = {
    ...salesInvoice,
    id: 'inv-P1',
    direction: 'input',
    counterparty: '沈阳晨光办公用品有限公司',
    templateName: '进项费用—办公用品',
  };
  const purchaseVouchers = utils.generateVouchers([purchaseInvoice], [], { accounts: invChart, periodKey: '2026-10' });
  check('采购发票借记费用科目', purchaseVouchers[0].entries.some((line) => line.accountCode === '5602' && line.debit > 0),
    purchaseVouchers[0].entries.map((l) => `${l.accountCode}:${l.debit}`).join(','));
  check('采购发票进项税用 2221002', purchaseVouchers[0].entries.some((line) => line.accountCode === '2221002'));
  check('办公用品贷记应付账款', purchaseVouchers[0].entries.some((line) => line.accountCode === '2202' && line.credit > 0));

  // 不传科目表时保持标准编码（向后兼容）
  const legacyInvoiceVouchers = utils.generateVouchers([salesInvoice], [], {});
  check('不传科目表回落 6xxx/标准编码',
    legacyInvoiceVouchers[0].entries.some((line) => line.accountCode === '6001'),
    legacyInvoiceVouchers[0].entries.map((l) => l.accountCode).join(','));

  // ---------------- 现金流量表分类（科目体系无关） ----------------
  section('现金流量表分类');
  const cf = load('cashflow.js');
  const cfChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2211', name: '应付职工薪酬', category: 'liability', direction: 'credit', enabled: true },
    { code: '2221', name: '应交税费', category: 'liability', direction: 'credit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5401', name: '主营业务成本', category: 'profit', direction: 'debit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '1601', name: '固定资产', category: 'asset', direction: 'debit', enabled: true },
    { code: '2001', name: '短期借款', category: 'liability', direction: 'credit', enabled: true },
    { code: '3001', name: '实收资本', category: 'equity', direction: 'credit', enabled: true },
    { code: '3104', name: '利润分配', category: 'equity', direction: 'credit', enabled: true },
  ];

  check('5xxx 收款（收入）归入销售收到现金',
    cf.classifyCashFlow('5001', 'in', cfChart) === '销售商品、提供劳务收到的现金',
    cf.classifyCashFlow('5001', 'in', cfChart));
  check('5xxx 成本付款归入购买商品支付现金',
    cf.classifyCashFlow('5401', 'out', cfChart) === '购买商品、接受劳务支付的现金',
    cf.classifyCashFlow('5401', 'out', cfChart));
  check('工资归入支付职工薪酬',
    cf.classifyCashFlow('2211', 'out', cfChart) === '支付给职工以及为职工支付的现金');
  check('税费归入支付各项税费',
    cf.classifyCashFlow('2221', 'out', cfChart) === '支付的各项税费');
  check('购建固定资产归入投资活动',
    cf.classifyCashFlow('1601', 'out', cfChart) === '购建固定资产、无形资产和其他长期资产支付的现金');
  check('借款归入筹资活动（流入）',
    cf.classifyCashFlow('2001', 'in', cfChart) === '取得借款收到的现金');
  check('实收资本归入吸收投资',
    cf.classifyCashFlow('3001', 'in', cfChart) === '吸收投资收到的现金');
  check('利润分配归入分配股利',
    cf.classifyCashFlow('3104', 'out', cfChart) === '分配股利、利润或偿付利息支付的现金');
  check('费用类归入支付其他经营现金',
    cf.classifyCashFlow('5602', 'out', cfChart) === '支付其他与经营活动有关的现金');

  // 无科目表时退回编码前缀判断
  check('无科目表时 6001 仍识别为销售收款',
    cf.classifyCashFlow('6001', 'in') === '销售商品、提供劳务收到的现金');
  check('无科目表时 6602 识别为支付其他',
    cf.classifyCashFlow('6602', 'out') === '支付其他与经营活动有关的现金');

  // 完整报表：期末现金 = 期初 + 三段净额
  const cfVouchers = [
    voucher('记-CF-001', 'manual', [entry('1002', '银行存款', 10000, 0), entry('5001', '主营业务收入', 0, 10000)]),
    voucher('记-CF-002', 'manual', [entry('5602', '管理费用', 2000, 0), entry('1002', '银行存款', 0, 2000)]),
  ];
  const cfRows = cf.buildCashFlow(cfVouchers, [{ code: '1002', name: '银行存款', debit: 5000, credit: 0 }], cfChart);
  const cfNames = cfRows.map((row) => row.name);
  check('现金流量表含经营/投资/筹资三段',
    cfNames.some((n) => n.includes('经营活动')) && cfNames.some((n) => n.includes('投资活动')) &&
      cfNames.some((n) => n.includes('筹资活动')));
  check('经营净额 = 10,000 − 2,000 = 8,000',
    cfRows.find((row) => row.name === '经营活动产生的现金流量净额').current === 8000,
    String(cfRows.find((row) => row.name === '经营活动产生的现金流量净额').current));
  check('期末现金 = 期初 5,000 + 净增加 8,000 = 13,000',
    cfRows.find((row) => row.name.includes('期末现金')).current === 13000,
    String(cfRows.find((row) => row.name.includes('期末现金')).current));

  // ---------------- 迁移文件自动识别 ----------------
  section('迁移文件自动识别');
  const detect = load('fileDetect.js');

  const detectCases = [
    {
      label: '凭证明细',
      rows: [
        ['期间', '凭证号', '日期', '摘要', '科目代码', '科目名称', '借方金额', '贷方金额'],
        ['2026-10', '记-1', '2026-10-31', '收入', '5001', '主营业务收入', '', '1000'],
      ],
      expected: 'voucher',
    },
    {
      label: '科目表',
      rows: [
        ['科目编码', '科目名称', '科目类别', '余额方向'],
        ['5001', '主营业务收入', '损益', '贷'],
      ],
      expected: 'account',
    },
    {
      label: '期初余额',
      rows: [
        ['科目编码', '科目名称', '期初余额', '期初方向'],
        ['1002', '银行存款', '1000', '借'],
      ],
      expected: 'opening',
    },
    {
      label: '科目余额表',
      rows: [
        ['科目编码', '科目名称', '期初借方', '本期借方', '本期贷方', '期末借方'],
        ['1002', '银行存款', '100', '200', '50', '250'],
      ],
      expected: 'trialBalance',
    },
    {
      label: '发票明细',
      rows: [
        ['发票号码', '开票日期', '销方名称', '购方名称', '价税合计'],
        ['26212000001', '2026-10-01', 'A公司', 'B公司', '100'],
      ],
      expected: 'invoice',
    },
  ];

  detectCases.forEach((item) => {
    const result = detect.detectTableKind(item.rows);
    check(`识别 ${item.label}`, result.kind === item.expected, `${result.kind} (${result.reason})`);
  });

  check('无法识别的表格返回 unknown',
    detect.detectTableKind([['姓名', '年龄'], ['张三', '20']]).kind === 'unknown');
  check('空表格不抛错', detect.detectTableKind([]).kind === 'unknown');

  // 表头前有标题行也能识别
  check('表头前有标题行仍能识别', (() => {
    const result = detect.detectTableKind([
      ['某某公司凭证列表'],
      ['制表人：张三'],
      ['期间', '凭证号', '日期', '摘要', '科目代码', '科目名称', '借方金额', '贷方金额'],
      ['2026-10', '记-1', '2026-10-31', '收入', '5001', '主营业务收入', '', '1000'],
    ]);
    return result.kind === 'voucher' && result.headerRow === 2;
  })(), JSON.stringify(detect.detectTableKind([
    ['某某公司凭证列表'],
    ['制表人：张三'],
    ['期间', '凭证号', '日期', '摘要', '科目代码', '科目名称', '借方金额', '贷方金额'],
  ])));

  check('科目余额表不会被误判为期初余额', (() => {
    const result = detect.detectTableKind([
      ['科目编码', '科目名称', '期初借方', '本期借方', '本期贷方', '期末借方'],
      ['1002', '银行存款', '100', '200', '50', '250'],
    ]);
    return result.kind === 'trialBalance';
  })());

  check('识别结果带中文标签', detect.kindLabel('voucher') === '凭证明细' && detect.kindLabel('unknown') === '无法识别');

  // ---------------- 年结 → 次年开账完整链路 ----------------
  section('年结后次年开账');
  const chainAccounts = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2221', name: '应交税费', category: 'liability', direction: 'credit', enabled: true },
    { code: '3001', name: '实收资本', category: 'equity', direction: 'credit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '3104', name: '利润分配—未分配利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '5701', name: '所得税费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  // 期初平衡：资产 100,000 = 本年利润 80,000 + 实收资本 20,000
  const chainOpening = [
    { code: '1002', name: '银行存款', debit: 60000, credit: 0 },
    { code: '1122', name: '应收账款', debit: 40000, credit: 0 },
    { code: '3103', name: '本年利润', debit: 0, credit: 80000 },
    { code: '3001', name: '实收资本', debit: 0, credit: 20000 },
  ];
  const decChainVouchers = [
    { ...voucher('记-CH-001', 'manual', [
      entry('1002', '银行存款', 10100, 0),
      entry('5001', '主营业务收入', 0, 10000),
      entry('2221', '应交税费', 0, 100),
    ]), date: '2026-12-31' },
    { ...voucher('记-CH-002', 'manual', [
      entry('5602', '管理费用', 2000, 0),
      entry('1002', '银行存款', 0, 2000),
    ]), date: '2026-12-31' },
  ];
  const chainPlan = closing.buildClosingPlan(decChainVouchers, chainAccounts, {
    opening: chainOpening,
    periodKey: '2026-12',
  });
  const chainClosing = closing.buildClosingVouchers(decChainVouchers, chainPlan);
  const chainAll = [...decChainVouchers, ...chainClosing];
  const chainTrial = statements.computeTrialBalance(chainAll, chainOpening);
  const openingModule = load('opening.js');
  const chainNextOpening = openingModule.openingFromEnding(chainTrial);
  const balanceOf = (code) => {
    const row = chainNextOpening.find((item) => item.code === code);
    return row ? Math.round((row.debit - row.credit) * 100) / 100 : 0;
  };

  check('年结后本年利润结平为 0', balanceOf('3103') === 0, String(balanceOf('3103')));
  check('利润分配贷方 = 全年利润 87,600', balanceOf('3104') === -87600, String(balanceOf('3104')));
  check('次年货币资金 = 期初 + 本期净流入',
    balanceOf('1002') + balanceOf('1122') === 108100,
    `${balanceOf('1002')}+${balanceOf('1122')}`);

  const chainSheet = statements.computeBalanceSheetByAccounts([], chainNextOpening, chainAccounts);
  check('次年开账资产负债表平衡', chainSheet.balanced,
    `资产 ${chainSheet.assetTotal} / 负债权益 ${Math.round((chainSheet.liabilityTotal + chainSheet.equityTotal) * 100) / 100}`);
  const chainIncome = statements.computeIncomeByAccounts([], chainAccounts);
  check('次年空账期初利润表为 0', chainIncome.revenue === 0 && chainIncome.netProfit === 0,
    `${chainIncome.revenue}/${chainIncome.netProfit}`);

  // ---------------- 结账入口唯一性（单户 vs 批量必须一致） ----------------
  section('结账入口一致性');
  const unified = closing.buildPeriodClosing(decChainVouchers, {
    accounts: chainAccounts,
    opening: chainOpening,
    periodKey: '2026-12',
  });
  check('统一入口生成 4 张结转凭证（含年结）', unified.length === 4, String(unified.length));
  check('统一入口含年结凭证', unified.some((item) => item.templateName.includes('年结')),
    unified.map((item) => item.templateName).join(' | '));

  // 与手动两步调用的结果逐张一致
  const manualPlan = closing.buildClosingPlan(decChainVouchers, chainAccounts, {
    opening: chainOpening,
    periodKey: '2026-12',
  });
  const manualVouchers = closing.buildClosingVouchers(decChainVouchers, manualPlan);
  check('统一入口与手工两步结果一致',
    unified.length === manualVouchers.length &&
      unified.every((item, index) =>
        Math.abs(
          item.entries.reduce((sum, line) => sum + line.debit, 0) -
            manualVouchers[index].entries.reduce((sum, line) => sum + line.debit, 0)
        ) < 0.005
      ),
    `${unified.length} vs ${manualVouchers.length}`);

  // 漏传期间时不应生成年结（这正是批量结账原来犯的错）
  const withoutPeriod = closing.buildPeriodClosing(decChainVouchers, {
    accounts: chainAccounts,
    opening: chainOpening,
  });
  check('漏传期间则无年结（回归：批量结账原缺陷）',
    !withoutPeriod.some((item) => item.templateName.includes('年结')),
    withoutPeriod.map((item) => item.templateName).join(' | '));

  // ---------------- 期初按期间存储（新建客户路径） ----------------
  section('期初按期间存储');
  const openingModule2 = load('opening.js');

  // 旧数据：只有 opening，没有 openings
  const legacyData = {
    opening: [
      { code: '1002', name: '银行存款', debit: 50000, credit: 0 },
      { code: '3001', name: '实收资本', debit: 0, credit: 50000 },
    ],
  };
  check('旧数据当期期初可读出', openingModule2.resolveOpening(legacyData, '2026-11').length === 2,
    String(openingModule2.resolveOpening(legacyData, '2026-11').length));

  // 翻月时若直接写 openings，旧期初会丢失 —— 这正是要修的 bug
  const totalOf = (rows) => Math.round(rows.reduce((sum, row) => sum + row.debit + row.credit, 0) * 100) / 100;
  const naiveAfterAdvance = { ...legacyData, openings: { '2026-12': [] } };
  check('（复现）未迁移旧期初时当月期初变成全零',
    totalOf(openingModule2.resolveOpening(naiveAfterAdvance, '2026-11')) === 0,
    String(totalOf(openingModule2.resolveOpening(naiveAfterAdvance, '2026-11'))));

  // 用 seedOpeningByPeriod 迁移后，当期期初保留
  const seeded = openingModule2.seedOpeningByPeriod(legacyData, '2026-11');
  check('迁移后旧期初进入当期', seeded.openings && seeded.openings['2026-11'].length === 2,
    JSON.stringify(Object.keys(seeded.openings || {})));
  const seededAfterAdvance = {
    ...seeded,
    openings: { ...seeded.openings, '2026-12': [{ code: '1002', name: '银行存款', debit: 52000, credit: 0 }] },
  };
  check('迁移并翻月后当期期初仍在',
    totalOf(openingModule2.resolveOpening(seededAfterAdvance, '2026-11')) === 100000,
    String(totalOf(openingModule2.resolveOpening(seededAfterAdvance, '2026-11'))));
  check('下期期初取新值',
    openingModule2.resolveOpening(seededAfterAdvance, '2026-12')[0].debit === 52000);

  // 已有 openings 时不应被旧字段覆盖
  const alreadyMigrated = {
    opening: [{ code: '1002', name: '银行存款', debit: 1, credit: 0 }],
    openings: { '2026-11': [{ code: '1002', name: '银行存款', debit: 999, credit: 0 }] },
  };
  check('已有 openings 时不被旧字段覆盖',
    openingModule2.seedOpeningByPeriod(alreadyMigrated, '2026-11').openings['2026-11'][0].debit === 999);

  // ---------------- 导出内容与页面一致 ----------------
  section('导出内容');
  // CSV 转义
  check('逗号自动加引号', exportMod.toCsv(['a'], [['x,y']]) === 'a\r\n"x,y"', exportMod.toCsv(['a'], [['x,y']]));
  check('双引号转义成两个', exportMod.toCsv(['a'], [['他说"你好"']]) === 'a\r\n"他说""你好"""',
    exportMod.toCsv(['a'], [['他说"你好"']]));
  check('换行加引号', exportMod.toCsv(['a'], [['第一行\n第二行']]).includes('"第一行\n第二行"'));
  check('数字不转义', exportMod.toCsv(['金额'], [[1234.56]]) === '金额\r\n1234.56');
  check('空值转空字符串', exportMod.toCsv(['a', 'b'], [[null, undefined]]) === 'a,b\r\n,');

  // 凭证分录导出：一行一条分录、金额两位小数、来源转中文
  const exportVouchers = [
    {
      ...voucher('记-EX-001', 'manual', [
        entry('1002', '银行存款', 1000, 0),
        entry('5001', '主营业务收入', 0, 1000),
      ]),
      summary: '收到货款',
    },
  ];
  const entryCsv = exportMod.buildVoucherEntriesCsv(exportVouchers);
  check('分录导出行数 = 分录条数', entryCsv.rows.length === 2, String(entryCsv.rows.length));
  check('金额格式两位小数', entryCsv.rows[0][6] === '1000.00', String(entryCsv.rows[0][6]));
  check('来源转成中文', entryCsv.rows[0][3] === '口头记账', String(entryCsv.rows[0][3]));
  check('空金额为空白', entryCsv.rows[0][7] === '', String(entryCsv.rows[0][7]));

  // 多客户台账导出：带客户与期间列
  const ledgerCsv = exportMod.buildAllLedgerCsv(
    [{ id: 'e1', name: '测试客户', period: '2026年10月' }],
    { e1: { vouchers: exportVouchers } }
  );
  check('多客户导出含客户与期间列',
    ledgerCsv.headers[0] === '客户' && ledgerCsv.headers[1] === '期间',
    ledgerCsv.headers.slice(0, 2).join(','));
  check('多客户导出行数正确', ledgerCsv.rows.length === 2, String(ledgerCsv.rows.length));
  check('导出客户名正确', ledgerCsv.rows[0][0] === '测试客户');

  // 四张表导出：与直接计算的结果一致
  const exportDataSet = {
    invoices: [],
    vouchers: [
      { ...voucher('记-S-001', 'manual', [
        entry('1002', '银行存款', 5000, 0),
        entry('5001', '主营业务收入', 0, 5000),
      ]), date: '2026-10-31' },
      { ...voucher('记-S-002', 'manual', [
        entry('5602', '管理费用', 1000, 0),
        entry('1002', '银行存款', 0, 1000),
      ]), date: '2026-10-31' },
    ],
    accounts: [
      { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
      { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
      { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    ],
    openings: { '2026-10': [{ code: '1002', name: '银行存款', debit: 2000, credit: 0 }] },
  };
  const exports = statementExport.buildAllStatementExports(
    [{ id: 'e2', name: '导出客户', period: '2026年10月' }],
    { e2: exportDataSet }
  );
  check('导出四张表', exports.length === 4, String(exports.length));

  const sheetExport = exports.find((item) => item.title.includes('资产负债'));
  const expectedSheet = statements.computeBalanceSheetByAccounts(
    exportDataSet.vouchers,
    exportDataSet.openings['2026-10'],
    exportDataSet.accounts
  );
  const assetRow = sheetExport.rows.find((row) => row[2] === '资产合计');
  check('导出资产合计与计算一致',
    assetRow && Math.abs(Number(assetRow[3]) - expectedSheet.assetTotal) < 0.005,
    `${assetRow && assetRow[3]} vs ${expectedSheet.assetTotal}`);

  const incomeExport = exports.find((item) => item.title.includes('利润'));
  const netRow = incomeExport.rows.find((row) => row[2] === '净利润');
  const expectedIncome = statements.computeIncomeByAccounts(exportDataSet.vouchers, exportDataSet.accounts);
  check('导出净利润与计算一致',
    netRow && Math.abs(Number(netRow[3]) - expectedIncome.netProfit) < 0.005,
    `${netRow && netRow[3]} vs ${expectedIncome.netProfit}`);

  const trialExport = exports.find((item) => item.title.includes('余额'));
  check('导出余额表含借贷两列', trialExport.headers.length >= 7,
    trialExport.headers.join(','));

  // ---------------- 利润表本年累计口径 ----------------
  section('利润表本年累计');
  const ytdChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  const ytdJan = [
    { ...voucher('记-YTD-01', 'manual', [
      entry('1002', '银行存款', 10000, 0),
      entry('5001', '主营业务收入', 0, 10000),
    ]), date: '2026-01-31' },
    { ...voucher('记-YTD-02', 'manual', [
      entry('5602', '管理费用', 2000, 0),
      entry('1002', '银行存款', 0, 2000),
    ]), date: '2026-01-31' },
  ];
  const ytdFeb = [
    { ...voucher('记-YTD-03', 'manual', [
      entry('1002', '银行存款', 5000, 0),
      entry('5001', '主营业务收入', 0, 5000),
    ]), date: '2026-02-28' },
  ];

  // 2 月本期只有收入、没有费用：累计列仍要显示费用，且本期列不受影响
  const ytdIncome = statements.computeIncomeByAccounts(ytdFeb, ytdChart, [...ytdJan, ...ytdFeb]);
  check('本期收入只算本月', ytdIncome.revenue === 5000, String(ytdIncome.revenue));
  check('累计收入 = 1 月 + 2 月', ytdIncome.ytd.revenue === 15000, String(ytdIncome.ytd.revenue));
  check('本月无费用则本期费用为 0', ytdIncome.admin === 0, String(ytdIncome.admin));
  check('累计费用仍显示 2,000', ytdIncome.ytd.admin === 2000, String(ytdIncome.ytd.admin));
  check('累计净利润 = 15,000 − 2,000', ytdIncome.ytd.netProfit === 13000, String(ytdIncome.ytd.netProfit));

  const adminRow = ytdIncome.rows.find((row) => row.code === '5602');
  check('本月无发生额的费用科目仍出现在累计表里', Boolean(adminRow), `rows=${ytdIncome.rows.length}`);
  check('该行本期 0 / 累计 2,000', adminRow && adminRow.current === 0 && adminRow.ytd === 2000,
    adminRow ? `${adminRow.current}/${adminRow.ytd}` : 'missing');

  // 不传累计凭证时，累计列等于本期（向后兼容）
  const noYtd = statements.computeIncomeByAccounts(ytdFeb, ytdChart);
  check('不传累计凭证时累计等于本期', noYtd.ytd.revenue === noYtd.revenue,
    `${noYtd.ytd.revenue} vs ${noYtd.revenue}`);

  // ---------------- 三表勾稽自检 ----------------
  section('三表勾稽自检');
  const art = load('articulation.js');
  const artChart = [
    { code: '1001', name: '库存现金', category: 'asset', direction: 'debit', enabled: true },
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '3001', name: '实收资本', category: 'equity', direction: 'credit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  const artOpening = [{ code: '1002', name: '银行存款', debit: 10000, credit: 0 }, { code: '3001', name: '实收资本', debit: 0, credit: 10000 }];
  const artVouchers = [
    voucher('记-AR-001', 'manual', [entry('1002', '银行存款', 500, 0), entry('5001', '主营业务收入', 0, 500)]),
  ];
  const artClean = art.checkArticulation(artVouchers, artOpening, artChart);
  check('勾稽自检返回 4 项', artClean.checks.length === 4, String(artClean.checks.length));
  check('干净账套试算平衡通过',
    artClean.checks.find((c) => c.key === 'trial-balance').level === 'pass');
  // 未结转损益时「本年利润」已并入权益，平衡检查应为通过而不是提醒
  check('未结转损益时勾稽通过',
    artClean.checks.find((c) => c.key === 'sheet-balanced').level === 'pass',
    artClean.checks.find((c) => c.key === 'sheet-balanced').level);
  check('勾稽说明含资产总计',
    artClean.checks.find((c) => c.key === 'sheet-balanced').detail.includes('资产总计'),
    artClean.checks.find((c) => c.key === 'sheet-balanced').detail);
  check('现金流与货币资金勾稽通过',
    artClean.checks.find((c) => c.key === 'cashflow-cash').level === 'pass');
  check('凭证借贷平衡通过',
    artClean.checks.find((c) => c.key === 'ledger-voucher').level === 'pass');
  check('干净账套无失败项', !artClean.failed);

  // 借贷不平衡的凭证应判失败
  const brokenVouchers = [
    voucher('记-AR-002', 'manual', [entry('1002', '银行存款', 100, 0), entry('5001', '主营业务收入', 0, 90)]),
  ];
  const artBroken = art.checkArticulation(brokenVouchers, artOpening, artChart);
  check('借贷不平的凭证被判定失败', artBroken.failed,
    artBroken.checks.filter((c) => c.level === 'fail').map((c) => c.title).join(','));

  // 结转后（无未结转损益）资产负债表应完全平衡
  const closedVouchers = [
    ...artVouchers,
    { ...voucher('记-AR-003', 'closing', [
      entry('5001', '主营业务收入', 500, 0),
      entry('3103', '本年利润', 0, 500),
    ]), summary: '结转本期损益', templateName: '结转损益' },
  ];
  const artClosed = art.checkArticulation(closedVouchers, artOpening, artChart);
  check('结转后资产负债表平衡通过',
    artClosed.checks.find((c) => c.key === 'sheet-balanced').level === 'pass',
    artClosed.checks.find((c) => c.key === 'sheet-balanced').detail);

  // ---------------- 口头记账（快捷凭证） ----------------
  section('口头记账');
  const manualChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2211', name: '应付职工薪酬', category: 'liability', direction: 'credit', enabled: true },
    { code: '2221', name: '应交税费', category: 'liability', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '5603', name: '财务费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  const manualExisting = [
    { number: '记-202610-001', entries: [] },
    { number: '记-202610-003', entries: [] },
    { number: '记-202611-007', entries: [] },
  ];

  const salaryVoucher = utils.createManualVoucher('salary', 81000, '', '2026-10-31', manualExisting, {
    accounts: manualChart,
    periodKey: '2026-10',
  });
  check('凭证号按月份生成并取最大序号+1', salaryVoucher.number === '记-202610-004', salaryVoucher.number);
  check('日期取传入日期', salaryVoucher.date === '2026-10-31');
  check('工资借记当前账套的管理费用', salaryVoucher.entries[0].accountCode === '5602',
    salaryVoucher.entries[0].accountCode);
  check('工资贷记应付职工薪酬', salaryVoucher.entries[1].accountCode === '2211');
  check('口头记账凭证借贷平衡', (() => {
    const debit = salaryVoucher.entries.reduce((sum, line) => sum + line.debit, 0);
    const credit = salaryVoucher.entries.reduce((sum, line) => sum + line.credit, 0);
    return Math.abs(debit - credit) < 0.005;
  })());

  const feeVoucher = utils.createManualVoucher('bank_fee', 12.5, '', '2026-10-31', manualExisting, {
    accounts: manualChart,
    periodKey: '2026-10',
  });
  check('手续费用财务费用 + 银行存款',
    feeVoucher.entries[0].accountCode === '5603' && feeVoucher.entries[1].accountCode === '1002',
    feeVoucher.entries.map((line) => line.accountCode).join(','));

  // 不传科目表时沿用标准编码，但编号仍按业务月份
  const legacyManual = utils.createManualVoucher('salary', 100, '', '2026-12-31', []);
  check('无科目表时编号仍按月份', legacyManual.number === '记-202612-001', legacyManual.number);
  check('无科目表时工资沿用 6602', legacyManual.entries[0].accountCode === '6602',
    legacyManual.entries[0].accountCode);

  // 同月连续记账不重号
  const secondManual = utils.createManualVoucher('tax', 300, '', '2026-10-31', [...manualExisting, salaryVoucher], {
    accounts: manualChart,
    periodKey: '2026-10',
  });
  check('同月连续记账不重号', secondManual.number === '记-202610-005', secondManual.number);

  // ---------------- 交付包（ZIP） ----------------
  section('交付包');
  const zipMod = load('zip.js');
  const delivery = load('delivery.js');

  check('CRC32 标准值', zipMod.crc32(new TextEncoder().encode('123456789')) === 0xcbf43926,
    zipMod.crc32(new TextEncoder().encode('123456789')).toString(16));

  const zipBytes = zipMod.buildZip([
    { name: 'a.txt', content: 'hello' },
    { name: '子目录/b.csv', content: 'x,y\r\n1,2' },
  ]);
  const readU32 = (offset) =>
    (zipBytes[offset] | (zipBytes[offset + 1] << 8) | (zipBytes[offset + 2] << 16) | (zipBytes[offset + 3] << 24)) >>> 0;
  check('ZIP 本地头签名', readU32(0) === 0x04034b50, readU32(0).toString(16));
  check('ZIP 中央目录结束签名', readU32(zipBytes.length - 22) === 0x06054b50, readU32(zipBytes.length - 22).toString(16));
  check('ZIP 文件数 = 2', (zipBytes[zipBytes.length - 12] | (zipBytes[zipBytes.length - 11] << 8)) === 2);
  check('ZIP 内含中文文件名（UTF-8 标志）', (zipBytes[7] & 0x08) === 0x08, String(zipBytes[6]) + '/' + String(zipBytes[7]));

  const deliveryChart = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
  ];
  const deliveryData = {
    invoices: [],
    vouchers: [
      {
        id: 'v1',
        number: '记-202610-001',
        date: '2026-10-31',
        summary: '收到货款',
        status: 'posted',
        source: 'manual',
        templateName: '人工',
        invoiceIds: [],
        entries: [
          { id: 'e1', summary: '收到货款', accountCode: '1002', accountName: '银行存款', debit: 10000, credit: 0 },
          { id: 'e2', summary: '收到货款', accountCode: '5001', accountName: '主营业务收入', debit: 0, credit: 10000 },
        ],
        createdAt: '',
      },
    ],
    accounts: deliveryChart,
    openings: { '2026-10': [] },
  };
  const pkg = delivery.buildDeliveryPackage(
    { id: 'e1', name: '测试客户有限公司', shortName: '测试客户', period: '2026年10月', standard: '小企业会计准则' },
    deliveryData,
    deliveryChart
  );

  check('交付包含 6 个文件', pkg.files.length === 6, String(pkg.files.length));
  check('交付包文件名含客户与期间',
    pkg.fileName === '测试客户-2026-10-财务资料.zip', pkg.fileName);
  check('交付包含四张报表',
    ['01-资产负债表.csv', '02-利润表.csv', '03-现金流量表.csv', '04-科目余额表.csv'].every((name) =>
      pkg.files.some((file) => file.name === name)
    ));
  check('交付包含凭证清单', pkg.files.some((file) => file.name === '05-凭证清单.csv'));
  check('交付包含说明文件', pkg.files.some((file) => file.name === '00-说明.txt'));

  const voucherCsv = pkg.files.find((file) => file.name === '05-凭证清单.csv').content;
  check('凭证清单一行一条分录', voucherCsv.trim().split('\r\n').length === 3, String(voucherCsv.trim().split('\r\n').length));
  check('凭证清单含来源中文', voucherCsv.includes('口头记账'), voucherCsv.split('\r\n')[1]);

  const readme = pkg.files.find((file) => file.name === '00-说明.txt').content;
  check('说明含客户名与期间', readme.includes('测试客户有限公司') && readme.includes('2026年10月'));
  check('说明含勾稽自检结论', readme.includes('勾稽自检'), readme.split('\r\n').slice(-6).join(' | '));
  check('交付包 ZIP 可解析', (() => {
    const endOffset = pkg.bytes.length - 22;
    const sig = (pkg.bytes[endOffset] | (pkg.bytes[endOffset + 1] << 8) | (pkg.bytes[endOffset + 2] << 16) | (pkg.bytes[endOffset + 3] << 24)) >>> 0;
    const count = pkg.bytes[endOffset + 10] | (pkg.bytes[endOffset + 11] << 8);
    return sig === 0x06054b50 && count === 6;
  })());

  // ---------------- 客户看账期间选择 ----------------
  section('看账期间选择');
  const portalMod = load('portal.js');
  const portalEnterprise = { id: 'e1', name: '测试客户', period: '2026年11月', standard: '小企业会计准则' };
  const portalData = {
    invoices: [],
    vouchers: [
      { id: 'v1', number: '记-202601-001', date: '2026-01-31', summary: '', status: 'posted', source: 'manual', templateName: '', invoiceIds: [], entries: [], createdAt: '' },
      { id: 'v2', number: '记-202603-001', date: '2026-03-31', summary: '', status: 'posted', source: 'manual', templateName: '', invoiceIds: [], entries: [], createdAt: '' },
      { id: 'v3', number: '记-202611-001', date: '2026-11-30', summary: '', status: 'posted', source: 'manual', templateName: '', invoiceIds: [], entries: [], createdAt: '' },
      { id: 'v4', number: '记-202612-001', date: '2026-12-31', summary: '', status: 'posted', source: 'manual', templateName: '', invoiceIds: [], entries: [], createdAt: '' },
    ],
    accounts: [],
    openings: { '2026-02': [] },
  };
  const portalPeriods = portalMod.listPortalPeriods(portalEnterprise, portalData);
  check('看账期间降序排列', portalPeriods[0] === '2026-11', portalPeriods.join(','));
  check('看账期间含期初月份', portalPeriods.includes('2026-02'), portalPeriods.join(','));
  check('看账期间排除未来月份', !portalPeriods.includes('2026-12'), portalPeriods.join(','));

  check('请求有效期间直接使用',
    portalMod.resolvePortalPeriod(portalPeriods, '2026-11', '2026-03').periodKey === '2026-03');
  check('未请求时用最近月份',
    portalMod.resolvePortalPeriod(portalPeriods, '2026-11', '').periodKey === '2026-11');
  const futureRequest = portalMod.resolvePortalPeriod(portalPeriods, '2026-11', '2026-12');
  check('请求未来月份回落到最近月份并标记', futureRequest.periodKey === '2026-11' && futureRequest.fallback);
  const badRequest = portalMod.resolvePortalPeriod(portalPeriods, '2026-11', '乱七八糟');
  check('非法期间格式回落并标记', badRequest.periodKey === '2026-11' && badRequest.fallback);
  check('无数据账套至少给出当前期间',
    portalMod.listPortalPeriods(portalEnterprise, undefined).join(',') === '2026-11');
  check('期间标签格式', portalMod.periodLabelOf('2026-03') === '2026年3月', portalMod.periodLabelOf('2026-03'));

  // ---------------- 浏览器缓存体积与降级 ----------------
  section('缓存体积与降级');
  const storageMod = load('storage.js');
  const makeDataSet = (count) => ({
    invoices: [],
    vouchers: Array.from({ length: count }, (_, index) => ({
      id: 'v' + index,
      number: '记-202601-' + String(index).padStart(4, '0'),
      date: '2026-01-31',
      summary: '测试凭证',
      status: 'posted',
      source: 'manual',
      templateName: '人工',
      invoiceIds: [],
      entries: [
        { id: 'e1', summary: '', accountCode: '1002', accountName: '银行存款', debit: 100, credit: 0 },
        { id: 'e2', summary: '', accountCode: '5001', accountName: '主营业务收入', debit: 0, credit: 100 },
      ],
      createdAt: '',
    })),
    accounts: [],
  });

  const smallState = {
    scope: 'enterprise',
    enterpriseId: 'e1',
    dataByEnterprise: { e1: makeDataSet(10) },
    enterprises: [{ id: 'e1', name: '客户一' }],
    audit: [{ id: 'a1', at: '2026-01-01', action: '测试', detail: '内容' }],
  };
  const smallBytes = storageMod.estimateStateBytes(smallState);
  check('体积估算为正数', smallBytes > 0, String(smallBytes));
  check('体积估算随凭证数增长',
    storageMod.estimateStateBytes({ ...smallState, dataByEnterprise: { e1: makeDataSet(100) } }) > smallBytes);

  const attempts = storageMod.buildCacheAttempts(smallState);
  check('降级方案为三级', attempts.length === 3, String(attempts.length));
  check('第一级标记 ok', attempts[0].status === 'ok');
  check('第二级去掉操作日志',
    attempts[1].status === 'trimmed' && attempts[1].payload.audit.length === 0 && Object.keys(attempts[1].payload.dataByEnterprise).length === 1);
  check('第三级只留元信息',
    attempts[2].status === 'metadata-only' && Object.keys(attempts[2].payload.dataByEnterprise).length === 0);
  check('降级不丢客户列表', attempts[2].payload.enterprises.length === 1);
  check('缓存预算为 4MB', storageMod.CACHE_BUDGET_BYTES === 4 * 1024 * 1024, String(storageMod.CACHE_BUDGET_BYTES));

  // 粗略量化：单张凭证约占多少字节，用于推算上限
  const oneVoucherBytes = storageMod.estimateStateBytes({
    ...smallState,
    dataByEnterprise: { e1: makeDataSet(1) },
  });
  const hundredVoucherBytes = storageMod.estimateStateBytes({
    ...smallState,
    dataByEnterprise: { e1: makeDataSet(100) },
  });
  const perVoucher = Math.round((hundredVoucherBytes - oneVoucherBytes) / 99);
  check('单张凭证体积在合理范围（300~800 字节）', perVoucher >= 300 && perVoucher <= 800, String(perVoucher));

  // ---------------- 自定义分录（自由录入） ----------------
  section('自定义分录');
  const customAccounts = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2241', name: '其他应付款', category: 'liability', direction: 'credit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  const customExisting = [{ number: '记-202611-001', entries: [] }, { number: '记-202611-005', entries: [] }];

  const rentVoucher = utils.createCustomVoucher(
    {
      date: '2026-11-30',
      summary: '付房租',
      lines: [
        { accountCode: '5602', debit: 5000, credit: 0 },
        { accountCode: '1002', debit: 0, credit: 5000 },
      ],
      periodKey: '2026-11',
    },
    customExisting,
    customAccounts
  );
  check('自定义凭证编号按月份接续', rentVoucher.number === '记-202611-006', rentVoucher.number);
  check('自定义凭证摘要保留', rentVoucher.summary === '付房租');
  check('科目名称取自科目表',
    rentVoucher.entries[0].accountName === '管理费用' && rentVoucher.entries[1].accountName === '银行存款',
    rentVoucher.entries.map((line) => line.accountName).join(','));
  check('自定义凭证借贷平衡', (() => {
    const debit = rentVoucher.entries.reduce((sum, line) => sum + line.debit, 0);
    const credit = rentVoucher.entries.reduce((sum, line) => sum + line.credit, 0);
    return Math.abs(debit - credit) < 0.005;
  })());

  const multiVoucher = utils.createCustomVoucher(
    {
      date: '2026-11-30',
      summary: '老板垫付',
      lines: [
        { accountCode: '5602', debit: 1000, credit: 0 },
        { accountCode: '1002', debit: 500, credit: 0 },
        { accountCode: '2241', debit: 0, credit: 1500 },
      ],
      periodKey: '2026-11',
    },
    customExisting,
    customAccounts
  );
  check('支持多借多贷（3 条分录）', multiVoucher.entries.length === 3, String(multiVoucher.entries.length));
  check('多借多贷也平衡',
    Math.abs(multiVoucher.entries.reduce((sum, line) => sum + line.debit - line.credit, 0)) < 0.005);

  check('借贷不平被拒绝',
    utils.validateCustomLines([
      { accountCode: '5602', debit: 100, credit: 0 },
      { accountCode: '1002', debit: 0, credit: 90 },
    ])[0].includes('借贷不平'));
  check('只有一行被拒绝',
    utils.validateCustomLines([{ accountCode: '5602', debit: 100, credit: 0 }]).length > 0);
  check('同一行借贷都填被拒绝',
    utils.validateCustomLines([{ accountCode: '5602', debit: 100, credit: 100 }]).length > 0);
  check('全空被拒绝', utils.validateCustomLines([]).length > 0);
  check('合法分录无错误',
    utils.validateCustomLines([
      { accountCode: '5602', debit: 5000, credit: 0 },
      { accountCode: '1002', debit: 0, credit: 5000 },
    ]).length === 0);

  let thrown = '';
  try {
    utils.createCustomVoucher(
      { date: '2026-11-30', summary: '', lines: [{ accountCode: '5602', debit: 100, credit: 0 }], periodKey: '2026-11' },
      customExisting,
      customAccounts
    );
  } catch (error) {
    thrown = error.message;
  }
  check('不平的分录直接抛错不生成凭证', thrown.length > 0, thrown);

  // ---------------- 凭证修改与删除 ----------------
  section('凭证修改与删除');
  const editAccounts = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '5602', name: '管理费用', category: 'profit', direction: 'debit', enabled: true },
  ];
  const editableVoucher = {
    id: 'v-edit-1',
    number: '记-202611-001',
    date: '2026-11-30',
    summary: '原摘要',
    status: 'posted',
    source: 'manual',
    templateName: '手工分录',
    invoiceIds: ['inv-1', 'inv-2'],
    entries: [
      { id: 'e1', summary: '原摘要', accountCode: '5602', accountName: '管理费用', debit: 100, credit: 0 },
      { id: 'e2', summary: '原摘要', accountCode: '1002', accountName: '银行存款', debit: 0, credit: 100 },
    ],
    createdAt: '',
  };

  const edited = utils.applyVoucherEdit(
    editableVoucher,
    {
      date: '2026-11-25',
      summary: '改后摘要',
      lines: [
        { accountCode: '5602', debit: 200, credit: 0 },
        { accountCode: '1002', debit: 0, credit: 200 },
      ],
    },
    editAccounts
  );
  check('改凭证保留原凭证号', edited.number === '记-202611-001', edited.number);
  check('改凭证更新日期与摘要', edited.date === '2026-11-25' && edited.summary === '改后摘要');
  check('改凭证更新金额', edited.entries[0].debit === 200 && edited.entries[1].credit === 200);
  check('改凭证保留来源与关联发票',
    edited.source === editableVoucher.source && edited.invoiceIds.length === 2);
  check('改凭证科目名取自科目表', edited.entries[0].accountName === '管理费用');

  let editThrown = '';
  try {
    utils.applyVoucherEdit(editableVoucher, {
      date: '2026-11-30',
      summary: '不平',
      lines: [
        { accountCode: '5602', debit: 100, credit: 0 },
        { accountCode: '1002', debit: 0, credit: 90 },
      ],
    }, editAccounts);
  } catch (error) {
    editThrown = error.message;
  }
  check('借贷不平的修改被拒绝', editThrown.includes('借贷不平'), editThrown);

  check('普通凭证未锁定可编辑', utils.canEditVoucher(editableVoucher, false).ok);
  check('已锁定期间不可编辑', !utils.canEditVoucher(editableVoucher, true).ok);
  check('结转凭证不可直接编辑',
    !utils.canEditVoucher({ ...editableVoucher, source: 'closing' }, false).ok);

  const editInvoices = [
    { id: 'inv-1', status: 'generated', voucherId: 'v-edit-1' },
    { id: 'inv-2', status: 'generated', voucherId: 'v-edit-1' },
    { id: 'inv-3', status: 'pending' },
  ];
  const removed = utils.removeVoucher([editableVoucher], editInvoices, 'v-edit-1');
  check('删除凭证后凭证数减少', removed.vouchers.length === 0, String(removed.vouchers.length));
  check('关联发票退回待生成', removed.releasedInvoices === 2, String(removed.releasedInvoices));
  check('发票状态回到 pending',
    removed.invoices.filter((invoice) => invoice.status === 'pending').length === 3);
  check('无关发票不受影响', removed.invoices.find((invoice) => invoice.id === 'inv-3').status === 'pending');

  const missingDelete = utils.removeVoucher([editableVoucher], editInvoices, 'not-exist');
  check('删除不存在的凭证不报错', missingDelete.vouchers.length === 1 && missingDelete.releasedInvoices === 0);

  // ---------------- 票据影像库（先收票后做账） ----------------
  section('票据影像库');
  const pend = load('pendings.js');
  const draft = (name, size) => ({
    name,
    mime: 'image/png',
    size,
    dataUrl: 'data:image/png;base64,AAAA',
  });

  const addedOnce = pend.addPendingDocuments([], [draft('票1.png', 100), draft('票2.png', 200)]);
  check('加入两张票据影像', addedOnce.docs.length === 2, String(addedOnce.docs.length));
  check('每张都有 id', addedOnce.docs.every((doc) => doc.id.startsWith('doc-')));

  const overBudget = pend.addPendingDocuments([], [draft('大图.png', 5 * 1024 * 1024)], undefined, 4 * 1024 * 1024);
  check('超出预算被拒绝', overBudget.added.length === 0 && overBudget.rejected.length === 1,
    JSON.stringify(overBudget.rejected.map((item) => item.name)));
  check('拒绝原因说明体积', overBudget.rejected[0].reason.includes('4.00 MB'), overBudget.rejected[0].reason);

  const partial = pend.addPendingDocuments(addedOnce.docs, [draft('票3.png', 100)], undefined, 450);
  const justOver = pend.addPendingDocuments(addedOnce.docs, [draft('票4.png', 200)], undefined, 450);
  check('刚好超出预算的仍被拒绝', justOver.added.length === 0, String(justOver.added.length));
  check('预算内继续接收', partial.added.length === 1, String(partial.added.length));

  check('统计已用体积', pend.totalPendingBytes(addedOnce.docs) === 300, String(pend.totalPendingBytes(addedOnce.docs)));
  check('删除一张后减少', pend.removePendingDocument(addedOnce.docs, addedOnce.docs[0].id).length === 1);

  const linkTarget = {
    id: 'v-link',
    number: '记-202611-001',
    date: '2026-11-30',
    summary: '测试',
    status: 'posted',
    source: 'manual',
    templateName: '手工分录',
    invoiceIds: [],
    entries: [],
    createdAt: '',
  };
  const linked = pend.linkPendingDocument(addedOnce.docs, addedOnce.docs[0].id, linkTarget);
  check('挂到凭证后从影像库移除', linked.docs.length === 1 && linked.linked);
  check('成为凭证附件', (linked.voucher.attachments || []).length === 1,
    String((linked.voucher.attachments || []).length));
  check('附件内容一致', linked.voucher.attachments[0].name === addedOnce.docs[0].name);
  check('挂不存在的票据不报错', (() => {
    const result = pend.linkPendingDocument(addedOnce.docs, 'not-exist', linkTarget);
    return !result.linked && result.docs.length === 2;
  })());

  check('备注可修改',
    pend.setPendingNote(addedOnce.docs, addedOnce.docs[0].id, '客户A 房租')[0].note === '客户A 房租');

  // ---------------- 操作留痕 ----------------
  section('操作留痕');
  const audit = load('audit.js');
  const one = audit.makeAuditEntry('执行结账', '生成 5 张结转凭证', { id: 'e1', name: '甲公司' });
  check('留痕含时间/动作/客户', !!one.at && one.action === '执行结账' && one.enterpriseName === '甲公司');
  let list = [];
  for (let i = 0; i < audit.AUDIT_LIMIT + 10; i += 1) {
    list = audit.appendAudit(list, audit.makeAuditEntry(`动作${i}`));
  }
  check('留痕数量封顶', list.length === audit.AUDIT_LIMIT, `${list.length} 条`);
  check('最新一条在最前', list[0].action === `动作${audit.AUDIT_LIMIT + 9}`, list[0].action);


  // ---------------- 进项税与红字冲销（已知答案） ----------------
  section('进项税 / 红字');

  const vatAccounts = [
    { code: '1002', name: '银行存款', category: 'asset', direction: 'debit', enabled: true },
    { code: '1405', name: '库存商品', category: 'asset', direction: 'debit', enabled: true },
    { code: '1122', name: '应收账款', category: 'asset', direction: 'debit', enabled: true },
    { code: '2221001', name: '应交税费—应交增值税（进项税额）', category: 'liability', direction: 'debit', enabled: true },
    { code: '2221005', name: '应交税费—应交增值税（销项税额）', category: 'liability', direction: 'credit', enabled: true },
    { code: '6401', name: '主营业务成本', category: 'profit', direction: 'debit', enabled: true },
    { code: '6001', name: '主营业务收入', category: 'profit', direction: 'credit', enabled: true },
    { code: '6403', name: '税金及附加', category: 'profit', direction: 'debit', enabled: true },
    { code: '6801', name: '所得税费用', category: 'profit', direction: 'debit', enabled: true },
    { code: '3103', name: '本年利润', category: 'equity', direction: 'credit', enabled: true },
  ];

  // 采购 1,060（成本 1,000 + 进项 60）；销售 2,120（收入 2,000 + 销项 120）
  const vatVouchers = [
    voucher('记-V-001', 'manual', [
      entry('1405', '库存商品', 1000, 0),
      entry('2221001', '进项税额', 60, 0),
      entry('1002', '银行存款', 0, 1060),
    ]),
    voucher('记-V-002', 'manual', [
      entry('1002', '银行存款', 2120, 0),
      entry('6001', '主营业务收入', 0, 2000),
      entry('2221005', '销项税额', 0, 120),
    ]),
    // 结转销售成本：成本 1,000 从库存商品转入主营业务成本
    voucher('记-V-003', 'manual', [
      entry('6401', '主营业务成本', 1000, 0),
      entry('1405', '库存商品', 0, 1000),
    ]),
  ];
  const vatPlan = closing.buildClosingPlan(vatVouchers, vatAccounts);
  check('应交增值税 = 销项 120 − 进项 60 = 60', Math.abs(vatPlan[0].amount - 60) < 0.005, String(vatPlan[0].amount));
  check('附加税 = 60 × 12% × 50% = 3.6', Math.abs(vatPlan[1].amount - 3.6) < 0.005, String(vatPlan[1].amount));
  check('利润总额 = 2000 − 1000 − 3.6 = 996.4', Math.abs(vatPlan[2].amount - 996.4) < 0.005, String(vatPlan[2].amount));
  check('所得税 = 996.4 × 5% = 49.82', Math.abs(vatPlan[3].amount - 49.82) < 0.005, String(vatPlan[3].amount));

  const vatIncome = statements.computeIncome(vatVouchers, vatAccounts);
  check('利润表营业收入 2,000', Math.abs(vatIncome.revenue - 2000) < 0.005, String(vatIncome.revenue));
  check('利润表（未结转口径）净利润 = 2000 − 1000 = 1000', Math.abs(vatIncome.netProfit - 1000) < 0.005, String(vatIncome.netProfit));

  // 红字冲销：收入 −1000 / 应收 −1000，试算仍平衡、收入净额减少
  const redVouchers = [
    voucher('记-R-001', 'manual', [
      entry('1122', '应收账款', 1000, 0),
      entry('6001', '主营业务收入', 0, 1000),
    ]),
    voucher('记-R-002', 'manual', [
      entry('1122', '应收账款', -1000, 0),
      entry('6001', '主营业务收入', 0, -1000),
    ]),
  ];
  const redTrial = statements.computeTrialBalance(redVouchers, []);
  const redDebit = redTrial.reduce((sum, row) => sum + row.endingDebit, 0);
  const redCredit = redTrial.reduce((sum, row) => sum + row.endingCredit, 0);
  check('红字冲销后试算仍平衡', Math.abs(redDebit - redCredit) < 0.005, `${redDebit} vs ${redCredit}`);
  const redIncome = statements.computeIncome(redVouchers, vatAccounts);
  check('红字冲销后收入净额为 0', Math.abs(redIncome.revenue) < 0.005, String(redIncome.revenue));

  // 跨期：12 月凭证不进入 11 月切片
  const crossData = {
    invoices: [],
    vouchers: [
      ...vatVouchers.map((v) => ({ ...v, date: '2026-11-30' })),
      { ...voucher('记-V-003', 'manual', [entry('1002', '银行存款', 500, 0), entry('6001', '主营业务收入', 0, 500)]), date: '2026-12-31' },
    ],
  };
  const novSlice = period.slicePeriod(crossData, '2026-11');
  check('跨期切片只含 11 月 3 张', novSlice.vouchers.length === 3, `${novSlice.vouchers.length} 张`);
  const novIncome = statements.computeIncome(novSlice.vouchers, vatAccounts);
  check('跨期切片收入不含 12 月', Math.abs(novIncome.revenue - 2000) < 0.005, String(novIncome.revenue));

  return failures;
}

module.exports = { runAll };
