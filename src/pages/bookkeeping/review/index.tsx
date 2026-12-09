import React, { useMemo, useState } from 'react';
import {
  Button,
  Card,
  Descriptions,
  Empty,
  Grid,
  Message,
  Progress,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconCheckCircle, IconClockCircle } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { reportData } from '@/bookkeeping/mockData';
import type { Invoice, Voucher, VoucherEntry, VoucherStatus } from '@/bookkeeping/types';
import { formatDate, formatMoney, formatTaxRate, voucherStatusText } from '@/bookkeeping/utils';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const near = (left: number, right: number) => Math.abs(left - right) < 0.005;
const OK_COLOR = '#00b42a';
const WARN_COLOR = '#ff7d00';

const statusColor: Record<VoucherStatus, string> = {
  draft: 'gray',
  review: 'orange',
  approved: 'green',
};

const sourceText: Record<Voucher['source'], string> = {
  invoice: '发票生成',
  manual: '口头记账',
  closing: '期末结转',
};

interface CheckItem {
  key: string;
  label: string;
  pass: boolean;
  detail: string;
}

export default function ReviewPage() {
  const { enterprise, data, updateData } = useEnterprise();
  const [selectedId, setSelectedId] = useState<string>('');
  // 按凭证号排序，列表顺序与台账保持一致
  const vouchers = useMemo(
    () => data.vouchers.slice().sort((left, right) => left.number.localeCompare(right.number)),
    [data.vouchers],
  );

  // 末级科目判定：如果某个科目编码是另一个已用科目编码的前缀，说明它不是末级科目
  const chartCodes = useMemo(() => {
    const codes = new Set<string>();
    reportData.trialBalance.forEach((item) => codes.add(item.code));
    data.vouchers.forEach((voucher) => voucher.entries.forEach((item) => codes.add(item.accountCode)));
    return Array.from(codes);
  }, [data.vouchers]);

  // 默认选中第一张待审核凭证；审核通过后自动跳到下一张待审核凭证
  const selected =
    vouchers.find((voucher) => voucher.id === selectedId) ||
    vouchers.find((voucher) => voucher.status !== 'approved') ||
    vouchers[0] ||
    null;

  if (!selected) {
    return (
      <Card>
        <Empty description="当前账套暂无凭证，请先在『发票与归组』或『财务台账』中生成凭证" />
      </Card>
    );
  }

  const approvedCount = vouchers.filter((voucher) => voucher.status === 'approved').length;
  const totalCount = vouchers.length;
  const pendingCount = totalCount - approvedCount;
  const progress = totalCount ? Math.round((approvedCount / totalCount) * 100) : 0;

  const entryDebit = sum(selected.entries.map((item) => item.debit));
  const entryCredit = sum(selected.entries.map((item) => item.credit));
  const balanced = near(entryDebit, entryCredit);
  const linkedInvoices = data.invoices.filter((invoice) => selected.invoiceIds.includes(invoice.id));
  const invoiceTotal = sum(linkedInvoices.map((invoice) => invoice.total));
  const periodKey = enterprise.period.replace('年', '-').replace('月', '');
  const inPeriod = selected.date.startsWith(periodKey);

  const nonLeafEntries = selected.entries.filter((item) =>
    chartCodes.some(
      (code) =>
        code !== item.accountCode &&
        code.length > item.accountCode.length &&
        code.startsWith(item.accountCode),
    ),
  );
  const nonLeafNames = Array.from(
    new Set(nonLeafEntries.map((item) => `${item.accountCode} ${item.accountName}`)),
  );
  const invoiceMatched = !selected.invoiceIds.length || near(invoiceTotal, entryDebit);

  const checks: CheckItem[] = [
    {
      key: 'balance',
      label: '借贷平衡',
      pass: balanced,
      detail: `借方合计 ${formatMoney(entryDebit)}，贷方合计 ${formatMoney(entryCredit)}`,
    },
    {
      key: 'leaf',
      label: '科目为末级',
      pass: nonLeafNames.length === 0,
      detail: nonLeafNames.length ? `存在上级科目入账：${nonLeafNames.join('、')}` : '全部分录使用末级科目',
    },
    {
      key: 'period',
      label: '期间未锁定',
      pass: inPeriod,
      detail: inPeriod ? `所属期间 ${enterprise.period} 处于开放状态` : `凭证日期 ${formatDate(selected.date)} 不属于 ${enterprise.period}`,
    },
    {
      key: 'invoice',
      label: '金额与发票一致',
      pass: invoiceMatched,
      detail: selected.invoiceIds.length
        ? `发票价税合计 ${formatMoney(invoiceTotal)}，凭证借方 ${formatMoney(entryDebit)}`
        : '无票业务，不涉及发票金额比对',
    },
  ];

  const approve = () => {
    if (selected.status === 'approved') return;
    if (!balanced) {
      Message.warning('借贷不平，暂不允许审核通过');
      return;
    }
    updateData((current) => ({
      ...current,
      vouchers: current.vouchers.map((item) =>
        item.id === selected.id ? { ...item, status: 'approved' as const } : item,
      ),
    }));
    Message.success(`凭证 ${selected.number} 已审核通过`);
  };

  const entryColumns = [
    { title: '摘要', dataIndex: 'summary', ellipsis: true },
    {
      title: '会计科目',
      width: 330,
      render: (_: unknown, entry: VoucherEntry) => `${entry.accountCode} ${entry.accountName}`,
    },
    {
      title: '借方',
      width: 140,
      align: 'right' as const,
      render: (_: unknown, entry: VoucherEntry) => (entry.debit ? formatMoney(entry.debit) : ''),
    },
    {
      title: '贷方',
      width: 140,
      align: 'right' as const,
      render: (_: unknown, entry: VoucherEntry) => (entry.credit ? formatMoney(entry.credit) : ''),
    },
  ];

  const invoiceColumns = [
    { title: '发票号码', dataIndex: 'number', width: 220 },
    { title: '对方单位', dataIndex: 'counterparty', ellipsis: true },
    { title: '开票日期', width: 100, render: (_: unknown, invoice: Invoice) => formatDate(invoice.date) },
    { title: '税率', width: 80, render: (_: unknown, invoice: Invoice) => formatTaxRate(invoice.taxRate) },
    {
      title: '金额',
      width: 130,
      align: 'right' as const,
      render: (_: unknown, invoice: Invoice) => formatMoney(invoice.amount),
    },
    {
      title: '税额',
      width: 130,
      align: 'right' as const,
      render: (_: unknown, invoice: Invoice) => formatMoney(invoice.tax),
    },
    {
      title: '价税合计',
      width: 140,
      align: 'right' as const,
      render: (_: unknown, invoice: Invoice) => <Text bold>{formatMoney(invoice.total)}</Text>,
    },
  ];

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 32 }}>
          <div style={{ minWidth: 260 }}>
            <Title heading={5} style={{ margin: 0 }}>凭证审核</Title>
            <Text type="secondary">{enterprise.name} · {enterprise.period} · 逐张核对分录与原始发票</Text>
          </div>
          <Space size={48}>
            <Statistic
              title="待审核"
              value={pendingCount}
              suffix="张"
              styleValue={{ color: pendingCount > 0 ? WARN_COLOR : undefined }}
            />
            <Statistic title="已审核" value={approvedCount} suffix="张" styleValue={{ color: OK_COLOR }} />
            <Statistic title="合计" value={totalCount} suffix="张" />
          </Space>
          <div style={{ width: 220 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>审核进度</Text>
              <Text style={{ fontSize: 12 }}>{approvedCount} / {totalCount}</Text>
            </div>
            <Progress percent={progress} showText={false} />
          </div>
        </div>
      </Card>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={8}>
          <Card
            title="凭证列表"
            extra={<Text type="secondary" style={{ fontSize: 12 }}>共 {totalCount} 张</Text>}
            style={{ height: '100%' }}
            bodyStyle={{ padding: 12 }}
          >
            <div style={{ maxHeight: 600, overflowY: 'auto', paddingRight: 2 }}>
              {vouchers.map((voucher) => {
                const active = voucher.id === selected.id;
                const debit = sum(voucher.entries.map((item) => item.debit));
                return (
                  <div
                    key={voucher.id}
                    onClick={() => setSelectedId(voucher.id)}
                    style={{
                      marginBottom: 10,
                      padding: '10px 12px',
                      cursor: 'pointer',
                      borderRadius: 6,
                      border: active ? '1px solid #165dff' : '1px solid var(--color-border-2)',
                      background: active ? '#e8f3ff' : '#fff',
                      transition: 'all .15s',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <Text bold style={{ fontSize: 13 }}>{voucher.number}</Text>
                      <Tag color={statusColor[voucher.status]} size="small">{voucherStatusText[voucher.status]}</Tag>
                    </div>
                    <div style={{ margin: '6px 0' }}>
                      <Text type="secondary" style={{ fontSize: 12 }} ellipsis>{voucher.summary}</Text>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <Text type="secondary" style={{ fontSize: 12 }}>{formatDate(voucher.date)} · {sourceText[voucher.source]}</Text>
                      <Text bold style={{ fontSize: 13 }}>{formatMoney(debit)}</Text>
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>
        </Col>

        <Col span={16}>
          <Card
            title="凭证详情"
            style={{ height: '100%' }}
            extra={
              <Space>
                <Tag color={statusColor[selected.status]}>{voucherStatusText[selected.status]}</Tag>
                <Button
                  type="primary"
                  onClick={approve}
                  disabled={selected.status === 'approved'}
                >
                  {selected.status === 'approved' ? '已审核' : '审核通过'}
                </Button>
              </Space>
            }
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
              <div>
                <Title heading={6} style={{ margin: 0 }}>{selected.number}</Title>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  {formatDate(selected.date)} · {selected.summary}
                </Text>
              </div>
              <Space size={8}>
                <Text type="secondary" style={{ fontSize: 12 }}>来源：{sourceText[selected.source]}</Text>
              </Space>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', margin: '16px 0 8px' }}>
              <Text bold>会计分录</Text>
              <Tag color={balanced ? 'green' : 'red'} size="small">{balanced ? '借贷平衡' : '借贷不平'}</Tag>
            </div>
            <Table
              rowKey="id"
              columns={entryColumns}
              data={selected.entries}
              pagination={false}
              size="small"
              footer={() => (
                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 40 }}>
                  <Text bold>借方合计 {formatMoney(entryDebit)}</Text>
                  <Text bold>贷方合计 {formatMoney(entryCredit)}</Text>
                </div>
              )}
            />

            <Descriptions
              style={{ marginTop: 16 }}
              column={3}
              data={[
                { label: '依据模板', value: selected.templateName || '—' },
                { label: '凭证来源', value: sourceText[selected.source] },
                { label: '附件发票', value: `${selected.invoiceIds.length} 张` },
              ]}
            />

            <div style={{ margin: '8px 0' }}>
              <Text bold>入账前检查</Text>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              {checks.map((item) => (
                <div
                  key={item.key}
                  style={{
                    display: 'flex',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 6,
                    background: 'var(--color-fill-1)',
                  }}
                >
                  {item.pass
                    ? <IconCheckCircle style={{ color: OK_COLOR, fontSize: 16, marginTop: 2 }} />
                    : <IconClockCircle style={{ color: WARN_COLOR, fontSize: 16, marginTop: 2 }} />}
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <Text bold style={{ fontSize: 13 }}>{item.label}</Text>
                      <Tag size="small" color={item.pass ? 'green' : 'orange'}>{item.pass ? '通过' : '待确认'}</Tag>
                    </div>
                    <div>
                      <Text type="secondary" style={{ fontSize: 12 }}>{item.detail}</Text>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </Col>
      </Row>

      <Card
        style={{ marginTop: 16 }}
        title={`关联发票（${linkedInvoices.length}）`}
        extra={<Text type="secondary" style={{ fontSize: 12 }}>原始发票 · 单位：元</Text>}
      >
        {linkedInvoices.length ? (
          <Table
            rowKey="id"
            columns={invoiceColumns}
            data={linkedInvoices}
            pagination={false}
            size="small"
          />
        ) : (
          <Empty description="无票业务" />
        )}
      </Card>
    </>
  );
}
