import React, { useMemo, useRef, useState } from 'react';
import {
  Button,
  Card,
  Input,
  Message,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { IconSearch, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { parseInvoiceFile } from '@/bookkeeping/importInvoices';
import type { Invoice, InvoiceLine } from '@/bookkeeping/types';
import {
  formatDate,
  formatMoney,
  formatTaxRate,
  generateVouchers,
  invoiceStatusText,
} from '@/bookkeeping/utils';

const { Title, Text } = Typography;

const moneyStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

type InvoiceTab = 'all' | 'output' | 'input' | 'review';

const statusColor: Record<Invoice['status'], string> = {
  pending: 'gray',
  needs_review: 'orange',
  generated: 'green',
};

/** 未命中模板的发票（模板名以“待确认”开头）同样属于需要人工确认的范围 */
const isNeedsReview = (invoice: Invoice) =>
  invoice.status === 'needs_review' || invoice.templateName.startsWith('待确认');

const lineColumns: TableColumnProps<InvoiceLine>[] = [
  { title: '明细项目', dataIndex: 'description' },
  {
    title: '金额',
    dataIndex: 'amount',
    align: 'right',
    width: 150,
    render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
  },
  {
    title: '税额',
    dataIndex: 'tax',
    align: 'right',
    width: 130,
    render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
  },
  {
    title: '税率',
    dataIndex: 'taxRate',
    align: 'right',
    width: 90,
    render: (value: number) => formatTaxRate(value),
  },
  {
    title: '价税合计',
    dataIndex: 'total',
    align: 'right',
    width: 150,
    render: (value: number) => (
      <Text bold style={moneyStyle}>
        {formatMoney(value)}
      </Text>
    ),
  },
];

export default function InvoicesPage() {
  const { enterprise, data, updateData, locked } = useEnterprise();
  const [tab, setTab] = useState<InvoiceTab>('all');
  const [keyword, setKeyword] = useState('');
  const [importing, setImporting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(
    () => ({
      all: data.invoices.length,
      output: data.invoices.filter((invoice) => invoice.direction === 'output').length,
      input: data.invoices.filter((invoice) => invoice.direction === 'input').length,
      review: data.invoices.filter(isNeedsReview).length,
    }),
    [data.invoices],
  );

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return [...data.invoices]
      .filter((invoice) => {
        if (tab === 'output' && invoice.direction !== 'output') return false;
        if (tab === 'input' && invoice.direction !== 'input') return false;
        if (tab === 'review' && !isNeedsReview(invoice)) return false;
        if (!query) return true;
        return [invoice.number, invoice.counterparty, invoice.templateName].some((field) =>
          field.toLowerCase().includes(query),
        );
      })
      .sort((left, right) => right.date.localeCompare(left.date) || right.number.localeCompare(left.number));
  }, [data.invoices, keyword, tab]);

  const filteredTotal = useMemo(
    () => filtered.reduce((total, invoice) => total + invoice.total, 0),
    [filtered],
  );

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const parsed = await parseInvoiceFile(file, enterprise.name);
      const existingNumbers = new Set(data.invoices.map((invoice) => invoice.number));
      const unique = parsed.filter((invoice) => !existingNumbers.has(invoice.number));
      if (!unique.length) {
        Message.warning('没有新的发票：文件中的发票号都已导入过');
        return;
      }

      // 未命中模板的发票停在“需确认”，不自动生成凭证
      const needsReview = unique.filter(isNeedsReview);
      const ready = unique.filter((invoice) => !isNeedsReview(invoice));
      const created = generateVouchers(ready, data.vouchers);
      const voucherByInvoice = new Map<string, string>();
      created.forEach((voucher) => {
        voucher.invoiceIds.forEach((id) => voucherByInvoice.set(id, voucher.id));
      });

      updateData((current) => ({
        invoices: [
          ...unique.map((invoice) => {
            const voucherId = voucherByInvoice.get(invoice.id);
            return voucherId
              ? { ...invoice, status: 'generated' as const, voucherId }
              : { ...invoice, status: invoice.status };
          }),
          ...current.invoices,
        ],
        vouchers: [...created, ...current.vouchers],
      }));

      const reviewHint = needsReview.length ? `，${needsReview.length} 张停在需确认` : '';
      Message.success(`已导入 ${unique.length} 张发票，多行明细自动合并；生成 ${created.length} 张凭证${reviewHint}`);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '导入失败，请检查文件格式');
    } finally {
      setImporting(false);
    }
  };

  const columns: TableColumnProps<Invoice>[] = [
    {
      title: '发票号 / 对方单位',
      dataIndex: 'number',
      width: 310,
      render: (_: unknown, invoice: Invoice) => (
        <div>
          <Text bold style={{ fontVariantNumeric: 'tabular-nums' }}>
            {invoice.number}
          </Text>
          <div style={{ marginTop: 2 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {invoice.counterparty}
            </Text>
          </div>
        </div>
      ),
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 84,
      render: (direction: Invoice['direction']) => (
        <Tag color={direction === 'output' ? 'green' : 'blue'}>
          {direction === 'output' ? '销项' : '进项'}
        </Tag>
      ),
    },
    {
      title: '开票日期',
      dataIndex: 'date',
      width: 108,
      render: (date: string) => formatDate(date),
    },
    {
      title: '不含税金额',
      dataIndex: 'amount',
      align: 'right',
      width: 136,
      render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
    },
    {
      title: '税额',
      dataIndex: 'tax',
      align: 'right',
      width: 118,
      render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
    },
    {
      title: '价税合计',
      dataIndex: 'total',
      align: 'right',
      width: 140,
      render: (value: number) => (
        <Text bold style={moneyStyle}>
          {formatMoney(value)}
        </Text>
      ),
    },
    {
      title: '归组规则',
      dataIndex: 'templateName',
      render: (name: string) =>
        name.startsWith('待确认') ? <Text type="warning">{name}</Text> : <Text>{name}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 96,
      render: (status: Invoice['status']) => (
        <Tag color={statusColor[status]}>{invoiceStatusText[status]}</Tag>
      ),
    },
  ];

  return (
    <>
      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 24,
          }}
        >
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              发票与归组
            </Title>
            <Text type="secondary">
              一个发票号对应一张发票，多行明细自动合并；没有命中模板的发票停在需确认
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period} · 税号 {enterprise.taxNo}
              </Text>
            </div>
          </div>
          <Space>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = '';
              }}
            />
            <Button
              type="primary"
              icon={<IconUpload />}
              loading={importing}
              disabled={locked}
              onClick={() => fileRef.current?.click()}
            >
              导入发票
            </Button>
          </Space>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Tabs
          activeTab={tab}
          onChange={(key) => setTab(key as InvoiceTab)}
          extra={
            <Space size={12}>
              <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                筛选 {filtered.length} 张 · 价税合计 {formatMoney(filteredTotal)}
              </Text>
              <Input
                allowClear
                prefix={<IconSearch />}
                placeholder="搜索发票号、对方单位或模板名"
                style={{ width: 280 }}
                value={keyword}
                onChange={setKeyword}
              />
            </Space>
          }
        >
          <Tabs.TabPane
            key="all"
            title={
              <span>
                全部 <Text type="secondary">{counts.all}</Text>
              </span>
            }
          />
          <Tabs.TabPane
            key="output"
            title={
              <span>
                销项 <Text type="secondary">{counts.output}</Text>
              </span>
            }
          />
          <Tabs.TabPane
            key="input"
            title={
              <span>
                进项 <Text type="secondary">{counts.input}</Text>
              </span>
            }
          />
          <Tabs.TabPane
            key="review"
            title={
              <span>
                需确认 <Text type="secondary">{counts.review}</Text>
              </span>
            }
          />
        </Tabs>

        <Table
          rowKey="id"
          style={{ marginTop: 8 }}
          columns={columns}
          data={filtered}
          pagination={{ pageSize: 10, showTotal: true }}
          scroll={{ x: 1180 }}
          expandedRowRender={(invoice: Invoice) => {
            const voucher = data.vouchers.find((item) => item.id === invoice.voucherId);
            return (
              <div style={{ padding: '4px 8px 12px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    marginBottom: 10,
                  }}
                >
                  <Space size={16}>
                    <Text bold>发票明细（{invoice.lines.length} 行）</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      票种：{invoice.type}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      综合税率：{formatTaxRate(invoice.taxRate)}
                    </Text>
                  </Space>
                  {voucher ? (
                    <Tag color="green">归属凭证：{voucher.number} · 已归组</Tag>
                  ) : (
                    <Tag color="orange">归属凭证：尚未生成</Tag>
                  )}
                </div>
                <Table
                  rowKey="id"
                  size="small"
                  pagination={false}
                  data={invoice.lines}
                  columns={lineColumns}
                />
              </div>
            );
          }}
        />
      </Card>
    </>
  );
}
