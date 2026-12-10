import React, { useMemo } from 'react';
import {
  Alert,
  Card,
  Descriptions,
  Divider,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import type { Invoice, InvoiceDirection } from '@/bookkeeping/types';
import { formatDate, formatMoney, formatTaxRate } from '@/bookkeeping/utils';

const { Title, Text } = Typography;

type TemplateDirection = InvoiceDirection | 'mixed';

interface TemplateStat {
  key: string;
  name: string;
  direction: TemplateDirection;
  invoiceCount: number;
  totalAmount: number;
  mergeStrategy: string;
  version: string;
}

const directionMeta: Record<TemplateDirection, { text: string; color: string }> = {
  output: { text: '销项', color: 'arcoblue' },
  input: { text: '进项', color: 'green' },
  mixed: { text: '混合', color: 'gray' },
};

const mergeStrategyText = (direction: TemplateDirection) =>
  direction === 'output' ? '同一客户同月合并' : '按张生成';

const sumBy = <T,>(items: T[], pick: (item: T) => number) =>
  items.reduce((total, item) => total + pick(item), 0);

export default function TemplatesPage() {
  const { enterprise, data, accounts } = useEnterprise();

  // 按数据里的 templateName 动态汇总，不写死模板清单
  const stats = useMemo<TemplateStat[]>(() => {
    const map = new Map<
      string,
      {
        name: string;
        directions: Set<InvoiceDirection>;
        invoiceCount: number;
        totalAmount: number;
      }
    >();

    data.invoices.forEach((invoice: Invoice) => {
      const current =
        map.get(invoice.templateName) ??
        {
          name: invoice.templateName,
          directions: new Set<InvoiceDirection>(),
          invoiceCount: 0,
          totalAmount: 0,
        };
      current.directions.add(invoice.direction);
      current.invoiceCount += 1;
      current.totalAmount += invoice.total;
      map.set(invoice.templateName, current);
    });

    return Array.from(map.values())
      .map((item) => {
        const direction: TemplateDirection =
          item.directions.size === 1 ? Array.from(item.directions)[0] : 'mixed';
        return {
          key: item.name,
          name: item.name,
          direction,
          invoiceCount: item.invoiceCount,
          totalAmount: item.totalAmount,
          mergeStrategy: mergeStrategyText(direction),
          version: 'v1',
        };
      })
      .sort((a, b) => b.invoiceCount - a.invoiceCount || a.name.localeCompare(b.name));
  }, [data.invoices]);

  const totalInvoiceCount = useMemo(() => sumBy(stats, (item) => item.invoiceCount), [stats]);
  const totalAmount = useMemo(() => sumBy(stats, (item) => item.totalAmount), [stats]);

  // 规则示例：优先「销项服务收入」，数据里没有时取任意一张销项模板
  const example = useMemo(
    () =>
      stats.find((item) => item.name === '销项服务收入') ??
      stats.find((item) => item.direction === 'output'),
    [stats],
  );

  const exampleInvoices = useMemo(
    () => (example ? data.invoices.filter((invoice) => invoice.templateName === example.name) : []),
    [data.invoices, example],
  );
  const exampleTypes = useMemo(
    () => Array.from(new Set(exampleInvoices.map((invoice) => invoice.type))),
    [exampleInvoices],
  );
  const exampleRates = useMemo(
    () => Array.from(new Set(exampleInvoices.map((invoice) => invoice.taxRate))).sort((a, b) => a - b),
    [exampleInvoices],
  );
  const lockedVoucherCount = useMemo(
    () =>
      example
        ? data.vouchers.filter((voucher) => voucher.templateName === example.name).length
        : 0,
    [data.vouchers, example],
  );
  const sampleInvoice = exampleInvoices[0];

  const columns = [
    {
      title: '模板名称',
      dataIndex: 'name',
      render: (name: string, record: TemplateStat) => (
        <Space size={8}>
          <Text bold>{name}</Text>
          <Tag color={directionMeta[record.direction].color}>{directionMeta[record.direction].text}</Tag>
        </Space>
      ),
    },
    {
      title: '命中发票数',
      dataIndex: 'invoiceCount',
      width: 130,
      align: 'right' as const,
      render: (count: number) => `${count} 张`,
    },
    {
      title: '合计金额（价税合计）',
      dataIndex: 'totalAmount',
      width: 210,
      align: 'right' as const,
      render: (amount: number) => formatMoney(amount),
    },
    {
      title: '合并策略',
      dataIndex: 'mergeStrategy',
      width: 200,
      render: (strategy: string) => (
        <Tag color={strategy.includes('同月') ? 'arcoblue' : 'gray'}>{strategy}</Tag>
      ),
    },
    {
      title: '状态',
      dataIndex: 'version',
      width: 110,
      render: () => <Tag color="green">启用</Tag>,
    },
  ];

  // 示例分录里的科目按当前账套科目表解析，兼容 5xxx / 6xxx 体系
  const exampleAccount = (pattern: RegExp, category: string, fallback: { code: string; name: string }) => {
    const hits = accounts.filter((row) => pattern.test(row.name) && row.category === category);
    if (!hits.length) return fallback;
    const best = [...hits].sort((left, right) => left.code.length - right.code.length)[0];
    return { code: best.code, name: best.name };
  };

  const receivableAccount = exampleAccount(/应收/, 'asset', { code: '1122', name: '应收账款' });
  const revenueAccount = exampleAccount(/主营|收入/, 'profit', { code: '6001', name: '主营业务收入' });
  const vatOutputAccount = exampleAccount(/销项/, 'liability', {
    code: '22210105',
    name: '应交税费—应交增值税（销项税额）',
  });

  const exampleEntries = [
    {
      key: 'debit',
      side: '借',
      accountCode: receivableAccount.code,
      accountName: receivableAccount.name,
      amountRule: '价税合计（不含税金额 + 税额）',
    },
    {
      key: 'credit-revenue',
      side: '贷',
      accountCode: revenueAccount.code,
      accountName: revenueAccount.name,
      amountRule: '不含税金额',
    },
    {
      key: 'credit-tax',
      side: '贷',
      accountCode: vatOutputAccount.code,
      accountName: vatOutputAccount.name,
      amountRule: '税额',
    },
  ];

  const ruleItems = example
    ? [
        {
          label: '匹配条件',
          span: 2,
          value: (
            <Space size={8} wrap>
              <Tag>发票类型：{exampleTypes.length ? exampleTypes.join(' / ') : '—'}</Tag>
              <Tag>我方 = 销方</Tag>
              <Tag>税率：{exampleRates.length ? exampleRates.map(formatTaxRate).join(' / ') : '—'}</Tag>
            </Space>
          ),
        },
        {
          label: '合并键',
          value: '客户名称 + 开票月份（同一客户同月合并为一张凭证）',
        },
        { label: '合并策略', value: example.mergeStrategy },
        {
          label: '命中发票',
          value: `${example.invoiceCount} 张 · 价税合计 ${formatMoney(example.totalAmount)}`,
        },
        {
          label: '已生成凭证',
          value: `${lockedVoucherCount} 张（锁定在生成时的模板版本）`,
        },
        { label: '版本', value: 'v1' },
        { label: '状态', value: <Tag color="green">启用</Tag> },
      ]
    : [];

  return (
    <>
      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 24,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              凭证模板
            </Title>
            <Text type="secondary">
              {enterprise.name} · {enterprise.period} · 共 {stats.length} 个模板命中 {totalInvoiceCount} 张发票
            </Text>
          </div>
          <Space size={8}>
            <Tag color="arcoblue">只读规则清单</Tag>
            <Tag>本期不支持编辑</Tag>
          </Space>
        </div>
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          content="每张记账凭证只能由一个模板生成；一个模板可以合并 N 张发票；已生成的凭证锁定在生成时的模板版本上。"
        />
      </Card>

      <Card style={{ marginTop: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 16,
            marginBottom: 12,
            flexWrap: 'wrap',
          }}
        >
          <div>
            <Title heading={6} style={{ margin: 0 }}>
              模板命中统计
            </Title>
            <Text type="secondary">
              按发票数据中的 templateName 动态汇总，新增模板会自动出现在这里。
            </Text>
          </div>
          <Text type="secondary">
            合计：{totalInvoiceCount} 张 · {formatMoney(totalAmount)}
          </Text>
        </div>
        <Table rowKey="key" columns={columns} data={stats} pagination={false} />
      </Card>

      {example ? (
        <Card style={{ marginTop: 16 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'flex-start',
              gap: 16,
              marginBottom: 16,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <Title heading={6} style={{ margin: 0 }}>
                模板规则示例 · {example.name}
              </Title>
              <Text type="secondary">一条完整规则 = 匹配条件 + 分录行 + 合并键 + 版本。</Text>
            </div>
            <Space size={8}>
              <Tag color="arcoblue">分录 3 行</Tag>
              <Tag>版本 {example.version}</Tag>
            </Space>
          </div>

          <Descriptions
            column={2}
            border
            data={ruleItems}
            labelStyle={{ width: 130, color: 'var(--color-text-2)' }}
          />

          <Divider style={{ margin: '20px 0 16px' }} />

          <Text bold>分录行</Text>
          <Table
            style={{ marginTop: 8 }}
            rowKey="key"
            pagination={false}
            data={exampleEntries}
            columns={[
              {
                title: '方向',
                dataIndex: 'side',
                width: 90,
                render: (side: string) => (
                  <Tag color={side === '借' ? 'arcoblue' : 'orange'}>{side}</Tag>
                ),
              },
              {
                title: '会计科目',
                render: (_: unknown, record: (typeof exampleEntries)[number]) =>
                  `${record.accountCode} ${record.accountName}`,
              },
              { title: '金额来源', dataIndex: 'amountRule' },
            ]}
          />

          {sampleInvoice ? (
            <Alert
              style={{ marginTop: 16 }}
              type="info"
              showIcon
              content={`示例：${formatDate(sampleInvoice.date)} 的发票 ${sampleInvoice.number}（价税合计 ${formatMoney(
                sampleInvoice.total,
              )}）→ 借 应收账款 ${formatMoney(sampleInvoice.total)}；贷 主营业务收入 ${formatMoney(
                sampleInvoice.amount,
              )}；贷 应交税费—应交增值税（销项税额） ${formatMoney(
                sampleInvoice.tax,
              )}。多行明细自动合并为一行分录。`}
            />
          ) : null}
        </Card>
      ) : (
        <Card style={{ marginTop: 16 }}>
          <Alert
            type="warning"
            showIcon
            content="当前账套还没有销项发票数据，导入发票后这里会展示模板规则的完整示例。"
          />
        </Card>
      )}
    </>
  );
}
