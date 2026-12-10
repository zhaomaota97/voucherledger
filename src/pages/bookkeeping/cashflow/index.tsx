import React, { useEffect, useState } from 'react';
import { Alert, Card, Table, Tabs, Tag, Typography } from '@arco-design/web-react';
import { CashflowItemRow, enterpriseApi } from '@/utils/apiClient';

export default function CashflowPage() {
  const [items, setItems] = useState<CashflowItemRow[]>([]);
  const [opening, setOpening] = useState<{ item: string; row_no: string; amount: number }[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    Promise.all([enterpriseApi.cashflowItems(), enterpriseApi.cashflowOpening()])
      .then(([a, b]) => {
        setItems(a.items || []);
        setOpening(b.items || []);
      })
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  }, []);

  const itemColumns = [
    { title: '科目编码', dataIndex: 'account_code', width: 110 },
    { title: '科目名称', dataIndex: 'account_name', width: 200 },
    { title: '现金流量主表项目', dataIndex: 'main_item' },
    { title: '现金流量附表项目', dataIndex: 'schedule_item' },
    {
      title: '方向',
      width: 120,
      render: (_: unknown, r: CashflowItemRow) =>
        r.inflow_flag || r.outflow_flag ? (
          <Tag color="arcoblue">已映射</Tag>
        ) : (
          <Tag>未映射</Tag>
        ),
    },
  ];

  const openingColumns = [
    { title: '项目', dataIndex: 'item' },
    { title: '行次', dataIndex: 'row_no', width: 80 },
    {
      title: '期初金额',
      dataIndex: 'amount',
      width: 160,
      render: (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>现金流量项目</Typography.Title>
      <Typography.Text type="secondary">
        科目到现金流量表项目的映射，是现金流量表取数的依据。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Tabs defaultActiveTab="items">
          <Tabs.TabPane key="items" title={`科目映射（${items.length}）`}>
            <Table
              rowKey="account_code"
              loading={loading}
              columns={itemColumns as any}
              data={items}
              pagination={{ pageSize: 20 }}
            />
          </Tabs.TabPane>
          <Tabs.TabPane key="opening" title={`初始金额（${opening.length}）`}>
            <Table
              rowKey="item"
              loading={loading}
              columns={openingColumns as any}
              data={opening}
              pagination={{ pageSize: 20 }}
            />
          </Tabs.TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
