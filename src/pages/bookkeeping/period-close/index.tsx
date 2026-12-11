import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Message, Popconfirm, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';

export default function PeriodClosePage() {
  const { period } = useEnterprise();
  const [closed, setClosed] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .periodStatus()
      .then((res: any) => setClosed(res.closed || []))
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const current = (period?.key || '').replace('-', '');

  const doClose = async () => {
    try {
      await enterpriseApi.closePeriod(current);
      Message.success(`已结账 ${current}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const doUnclose = async (p: string) => {
    try {
      await enterpriseApi.unclosePeriod(p);
      Message.success(`已反结账 ${p}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>结账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「结账」。结账表示该期间不再改动；误操作可以反结账（只能从最后一个已结账期间往回取消）。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Tag color="arcoblue">当前期间 {current}</Tag>
          <Tag color={closed.includes(current) ? 'green' : 'orange'}>
            {closed.includes(current) ? '已结账' : '未结账'}
          </Tag>
          <Button type="primary" onClick={doClose} disabled={closed.includes(current)}>
            结账
          </Button>
          <Button onClick={load} loading={loading}>
            刷新
          </Button>
        </Space>
        <Table
          rowKey="period"
          pagination={false}
          data={closed.map((p) => ({ period: p, isLast: p === closed[closed.length - 1] }))}
          columns={[
            { title: '已结账期间', dataIndex: 'period' },
            {
              title: '状态',
              dataIndex: 'isLast',
              width: 140,
              render: (v: boolean) =>
                v ? <Tag color="arcoblue">最近一期</Tag> : <Tag>已锁定</Tag>,
            },
            {
              title: '操作',
              width: 140,
              render: (_: unknown, r: any) =>
                r.isLast ? (
                  <Popconfirm title={`确认反结账 ${r.period}？`} onOk={() => doUnclose(r.period)}>
                    <a>反结账</a>
                  </Popconfirm>
                ) : (
                  <span style={{ color: '#c9cdd4' }}>需先取消后面期间</span>
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
