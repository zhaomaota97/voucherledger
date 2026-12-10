import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Card, Select, Space, Table, Tabs, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi, TicketTemplateRow } from '@/utils/apiClient';

export default function TicketTemplatesPage() {
  const [rows, setRows] = useState<TicketTemplateRow[]>([]);
  const [type, setType] = useState<string>('全部');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    enterpriseApi
      .ticketTemplates()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  }, []);

  const types = useMemo(
    () => ['全部', ...Array.from(new Set(rows.map((r) => r.ticket_type)))],
    [rows]
  );
  const filtered = type === '全部' ? rows : rows.filter((r) => r.ticket_type === type);

  const columns = [
    { title: '票据类型', dataIndex: 'ticket_type', width: 160 },
    { title: '序号', dataIndex: 'seq', width: 70 },
    { title: '摘要模板', dataIndex: 'summary_template' },
    {
      title: '分录',
      dataIndex: 'entries',
      render: (entries: any[]) => (
        <Space size={4} wrap>
          {(entries || []).map((e, i) => (
            <Tag key={i} color={e.side === 'debit' || e.dc === 1 ? 'arcoblue' : 'green'}>
              {e.side === 'debit' || e.dc === 1 ? '借' : '贷'} {e.accountNumber} {e.accountName}
              {e.amountSourceName ? ` · ${e.amountSourceName}` : ''}
            </Tag>
          ))}
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>票据凭证模板</Typography.Title>
      <Typography.Text type="secondary">
        账无忧「设置 → 票据凭证模版」导出：销售发票 2 条、采购普票 6 条、采购专票 6 条、
        费用票据 13 条、银行票据 17 条，共 44 条，均含完整借贷分录与取数来源。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <span>票据类型：</span>
          <Select value={type} onChange={setType} style={{ width: 200 }}>
            {types.map((t) => (
              <Select.Option key={t} value={t}>
                {t}
              </Select.Option>
            ))}
          </Select>
          <Tag color="arcoblue">共 {filtered.length} 条</Tag>
        </Space>
        <Table
          rowKey="id"
          loading={loading}
          columns={columns as any}
          data={filtered}
          pagination={{ pageSize: 20 }}
        />
      </Card>
    </div>
  );
}
