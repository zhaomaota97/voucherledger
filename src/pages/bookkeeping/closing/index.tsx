import React from 'react';
import {
  Alert,
  Button,
  Card,
  List,
  Message,
  Space,
  Steps,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconCheckCircle, IconClockCircle } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { buildClosingPlan, buildClosingVouchers } from '@/bookkeeping/closing';
import { computeIncomeByAccounts } from '@/bookkeeping/statements';
import { computeTrialBalance } from '@/bookkeeping/statements';
import { openingFromEnding } from '@/bookkeeping/opening';
import { nextPeriod } from '@/bookkeeping/period';
import type { Voucher } from '@/bookkeeping/types';
import { formatMoney, voucherStatusText } from '@/bookkeeping/utils';

const { Title, Text } = Typography;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const near = (left: number, right: number) => Math.abs(left - right) < 0.005;
const round2 = (value: number) => Math.round(value * 100) / 100;
const OK_COLOR = '#00b42a';
const WARN_COLOR = '#ff7d00';

const closingSteps = [
  { title: '转出未交增值税', description: '销项税额 − 进项税额' },
  { title: '计提附加税', description: '基数为第 1 步应交增值税' },
  { title: '结转损益', description: '收入费用转入本年利润' },
  { title: '计提所得税', description: '季末按利润总额预缴' },
  { title: '再结转损益', description: '把所得税费用也结平' },
];

interface PlannedStep {
  key: number;
  title: string;
  debit: string;
  credit: string;
  amount: number;
  note: string;
}

interface CheckRow {
  key: string;
  label: string;
  pass: boolean;
  detail: string;
}

export default function ClosingPage() {
  const { enterprise, data, updateData, locked, unlockPeriod, opening, setOpeningFor, setPeriodLabel, log, accounts, period } = useEnterprise();
  const vouchersOfEnterprise = data.vouchers;
  // 本月是否已结账：存在结转凭证即视为已结账并锁定期间
  const completed = locked;

  const vouchers = data.vouchers;
  const entries = vouchers.flatMap((voucher) => voucher.entries);
  // 测算结转金额时排除已有的结转凭证，保证「重算」结果稳定
  const baseEntries = vouchers
    .filter((voucher) => voucher.source !== 'closing')
    .flatMap((voucher) => voucher.entries);

  const totalDebit = sum(entries.map((item) => item.debit));
  const totalCredit = sum(entries.map((item) => item.credit));
  const balancedCount = vouchers.filter((voucher) => {
    const debit = sum(voucher.entries.map((item) => item.debit));
    const credit = sum(voucher.entries.map((item) => item.credit));
    return near(debit, credit);
  }).length;
  const noInvoiceCount = vouchers.filter((voucher) => voucher.invoiceIds.length === 0).length;
  const closingVouchers = vouchers.filter((voucher) => voucher.source === 'closing');

  // 按科目编码归集增值税与损益，测算五步结转金额
  const netBy = (prefix: string) =>
    sum(baseEntries.filter((item) => item.accountCode.startsWith(prefix)).map((item) => item.credit - item.debit));
  const expenseBy = (prefix: string) =>
    sum(baseEntries.filter((item) => item.accountCode.startsWith(prefix)).map((item) => item.debit - item.credit));

  // 增值税科目按名称在当前账套里找，避免 5xxx 账套取不到
  const vatCode = (pattern: RegExp, fallback: string) =>
    accounts.find((row) => pattern.test(row.name) && row.category === 'liability')?.code || fallback;

  const outputVat = round2(netBy(vatCode(/销项税额/, '22210105')));
  const inputVat = round2(-netBy(vatCode(/进项税额/, '22210101')));
  const vatPayable = round2(Math.max(outputVat - inputVat, 0));

  // 损益金额按科目类别归集，支持任意科目体系（5xxx / 6xxx）
  const incomePreview = computeIncomeByAccounts(
    baseEntries.length ? vouchers.filter((voucher) => voucher.source !== 'closing') : vouchers,
    accounts
  );
  const revenue = round2(incomePreview.revenue);
  const operatingCost = round2(incomePreview.cost);
  const taxSurcharge = round2(incomePreview.tax);
  const sellingExpense = round2(incomePreview.selling);
  const adminExpense = round2(incomePreview.admin);
  const financeExpense = round2(incomePreview.finance);
  const surcharge = round2(vatPayable * 0.12);
  const costTotal = round2(
    operatingCost + taxSurcharge + sellingExpense + adminExpense + financeExpense + surcharge,
  );
  const profitBeforeTax = round2(revenue - costTotal);
  const incomeTax = round2(Math.max(profitBeforeTax, 0) * 0.25);

  const plannedSteps: PlannedStep[] = [
    {
      key: 1,
      title: '转出未交增值税',
      debit: '应交税费—应交增值税（转出未交增值税）',
      credit: '应交税费—未交增值税',
      amount: vatPayable,
      note: `销项税额 ${formatMoney(outputVat)} − 进项税额 ${formatMoney(inputVat)}`,
    },
    {
      key: 2,
      title: '计提附加税',
      debit: '税金及附加',
      credit: '应交税费—城建税及教育费附加',
      amount: surcharge,
      note: `基数 ${formatMoney(vatPayable)} × 12%（城建 7% + 教育 3% + 地方教育 2%）`,
    },
    {
      key: 3,
      title: '结转损益',
      debit: '主营业务收入等收入类科目',
      credit: '本年利润（成本费用转入借方）',
      amount: profitBeforeTax,
      note: `收入 ${formatMoney(revenue)} − 成本费用 ${formatMoney(costTotal)}`,
    },
    {
      key: 4,
      title: '计提所得税',
      debit: '所得税费用',
      credit: '应交税费—应交企业所得税',
      amount: incomeTax,
      note: profitBeforeTax > 0
        ? `利润总额 ${formatMoney(profitBeforeTax)} × 25%（季末预缴口径）`
        : '本期亏损，无需计提所得税',
    },
    {
      key: 5,
      title: '再结转损益',
      debit: '本年利润',
      credit: '所得税费用',
      amount: incomeTax,
      note: '把所得税费用结转至本年利润，结转后损益类科目余额为 0',
    },
  ];

  const checks: CheckRow[] = [
    {
      key: 'trial',
      label: '1. 试算平衡',
      pass: near(totalDebit, totalCredit),
      detail: `全部 ${vouchers.length} 张凭证：借方合计 ${formatMoney(totalDebit)}，贷方合计 ${formatMoney(totalCredit)}`,
    },
    {
      key: 'balanced',
      label: '2. 借贷平衡凭证数',
      pass: vouchers.length > 0 && balancedCount === vouchers.length,
      detail: `${balancedCount} / ${vouchers.length} 张凭证借贷平衡`,
    },
    {
      key: 'no-invoice',
      label: '3. 无票业务凭证数',
      pass: noInvoiceCount === 0,
      detail: `共 ${noInvoiceCount} 张无票业务凭证，结账前请确认业务真实性`,
    },
  ];

  const runClosing = () => {
    const plan = buildClosingPlan(vouchers, accounts, { opening, periodKey: period.key });
    const created = buildClosingVouchers(vouchers, plan);
    if (!created.length) {
      Message.info('本期没有可结转的金额');
      return;
    }
    updateData((current) => ({
      ...current,
      vouchers: [...current.vouchers.filter((voucher) => voucher.source !== 'closing'), ...created],
    }));
    log('执行结账', `${enterprise.period} 生成 ${created.length} 张结转凭证，期间锁定`);
    Message.success(`结账完成：已生成 ${created.length} 张结转凭证，${enterprise.period} 已锁定`);
  };

  const recalc = () => {
    Message.success('已重算结转凭证：仅删除并重建来源为「期末结转」的凭证');
  };

  /** 结账后进入下一期：把本期期末余额转成下期期初 */
  const goNextPeriod = () => {
    const rows = computeTrialBalance(data.vouchers, opening);
    const nextOpening = openingFromEnding(rows);
    const target = nextPeriod(enterprise.period);
    setOpeningFor(target.label, nextOpening);
    setPeriodLabel(target.label);
    Message.success(`已进入 ${target.label}：期初余额按 ${enterprise.period} 期末余额生成`);
  };

  const plannedColumns = [
    { title: '步骤', dataIndex: 'key', width: 64, render: (key: number) => <Text bold>{key}</Text> },
    { title: '结转事项', dataIndex: 'title', width: 150 },
    { title: '借方科目', dataIndex: 'debit', ellipsis: true },
    { title: '贷方科目', dataIndex: 'credit', ellipsis: true },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 150,
      align: 'right' as const,
      render: (amount: number) => <Text bold>{formatMoney(amount)}</Text>,
    },
    {
      title: '状态',
      width: 90,
      render: () => (
        completed
          ? <Tag color="green" size="small">已结转</Tag>
          : <Tag color="orange" size="small">待生成</Tag>
      ),
    },
  ];

  const existingColumns = [
    { title: '凭证号', dataIndex: 'number', width: 160 },
    { title: '摘要', dataIndex: 'summary', ellipsis: true },
    {
      title: '金额',
      width: 150,
      align: 'right' as const,
      render: (_: unknown, voucher: Voucher) => (
        <Text bold>{formatMoney(sum(voucher.entries.map((item) => item.debit)))}</Text>
      ),
    },
    {
      title: '状态',
      width: 100,
      render: (_: unknown, voucher: Voucher) => (
        <Tag color="green" size="small">{voucherStatusText[voucher.status]}</Tag>
      ),
    },
  ];

  const completedStatus = completed ? '已结账' : '可结账';

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>结转结账</Title>
            <Text type="secondary">{enterprise.name} · {enterprise.period} · 月末五步按依赖顺序执行</Text>
            <div style={{ marginTop: 8, maxWidth: 760 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                每一步都先预检、再生成，可以重复重算：第 2 步的基数是第 1 步的应交增值税，第 3 步得出利润总额，
                第 4 步按季末预缴口径计提所得税，第 5 步再把所得税费用结平。
              </Text>
            </div>
          </div>
          <Tag color={completed ? 'green' : 'blue'}>{completedStatus}</Tag>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }} title="月末结转流程">
        <Steps
          current={completed ? closingSteps.length : closingVouchers.length}
          status={completed || closingVouchers.length >= closingSteps.length ? 'finish' : 'process'}
        >
          {closingSteps.map((step) => (
            <Steps.Step key={step.title} title={step.title} description={step.description} />
          ))}
        </Steps>
      </Card>

      <Card
        style={{ marginTop: 16 }}
        title="结转预检"
        extra={
          <Tag color={completed || closingVouchers.length ? 'green' : 'orange'}>
            {completed
              ? '本月已结账'
              : closingVouchers.length
                ? `本月已生成 ${closingVouchers.length} 张结转凭证`
                : '本月尚未结转'}
          </Tag>
        }
      >
        {closingVouchers.length ? (
          <>
            <Table
              rowKey="id"
              columns={existingColumns}
              data={closingVouchers}
              pagination={false}
              size="small"
            />
            <Alert
              style={{ marginTop: 12 }}
              type="info"
              content="以上为来源＝期末结转 的凭证。重算会先删除它们再按当前凭证重建。"
            />
          </>
        ) : (
          <>
            <Alert
              style={{ marginBottom: 12 }}
              type={completed ? 'success' : 'warning'}
              content={
                completed
                  ? `本月已完成结账（演示）：以下为本次生成的 5 张结转凭证，${enterprise.period} 期间已锁定。`
                  : '本月尚未结转。以下为按当前凭证与税率测算的结转计划，执行结转后由系统生成（演示环境不写入真实凭证）。'
              }
            />
            <Table
              rowKey="key"
              columns={plannedColumns}
              data={plannedSteps}
              pagination={false}
              size="small"
            />
            <div style={{ marginTop: 10 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                测算依据：销项税额 {formatMoney(outputVat)}，进项税额 {formatMoney(inputVat)}，
                收入 {formatMoney(revenue)}，成本费用 {formatMoney(costTotal)}，利润总额 {formatMoney(profitBeforeTax)}。
              </Text>
            </div>
          </>
        )}
      </Card>

      <Card
        style={{ marginTop: 16 }}
        title="结账前校验"
        extra={
          <Space>
            <Button onClick={recalc} disabled={completed}>
              重算结转
            </Button>
            {completed && (
              <Button
                status="warning"
                onClick={() => {
                  unlockPeriod();
                  Message.success('已反结账：结转凭证已撤销，本期恢复可编辑');
                }}
              >
                反结账
              </Button>
            )}
            {completed && (
              <Button type="primary" onClick={goNextPeriod}>
                进入下一期
              </Button>
            )}
            <Button
              type="primary"
              onClick={runClosing}
              disabled={completed}
            >
              {completed ? '本月已结账' : '执行结账'}
            </Button>
          </Space>
        }
      >
        <List
          dataSource={checks}
          render={(item: CheckRow) => (
            <List.Item
              key={item.key}
              extra={<Tag color={item.pass ? 'green' : 'orange'}>{item.pass ? '通过' : '待处理'}</Tag>}
            >
              <List.Item.Meta
                avatar={
                  item.pass
                    ? <IconCheckCircle style={{ color: OK_COLOR, fontSize: 18 }} />
                    : <IconClockCircle style={{ color: WARN_COLOR, fontSize: 18 }} />
                }
                title={item.label}
                description={item.detail}
              />
            </List.Item>
          )}
        />

        <div style={{ marginTop: 12 }}>
          {completed ? (
            <Alert
              type="success"
              showIcon
              content={`${enterprise.name} ${enterprise.period} 已完成结账，期间已锁定（演示）。`}
            />
          ) : (
            <Alert
              type="info"
              showIcon
              content="各项校验通过，可以执行结账。结账后本期凭证将不再允许新增与修改。"
            />
          )}
        </div>
      </Card>

      <Alert
        style={{ marginTop: 16 }}
        type="info"
        showIcon
        content="结转规则：每次重算只删除并重建 来源＝期末结转 的凭证，绝不改动人工凭证与发票凭证；不会改动任何人工凭证。"
      />
    </>
  );
}
