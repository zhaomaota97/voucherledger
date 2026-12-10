import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Message,
  Popconfirm,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { enterpriseApi, RecycleRow } from '@/utils/apiClient';

export default function RecyclePage() {
  const [rows, setRows] = useState<RecycleRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .recycle()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const restore = async (id: number) => {
    try {
      await enterpriseApi.restore(id);
      Message.success('已恢复到台账');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const purge = async (id: number) => {
    try {
      await enterpriseApi.purge(id);
      Message.success('已彻底删除');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const columns = [
    { title: '凭证号', dataIndex: 'number', width: 160 },
    { title: '日期', dataIndex: 'date', width: 120 },
    { title: '摘要', dataIndex: 'summary' },
    { title: '分录数', dataIndex: 'entries', width: 90 },
    {
      title: '金额',
      dataIndex: 'amount',
      width: 140,
      render: (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2 }),
    },
    { title: '删除时间', dataIndex: 'deleted_at', width: 180 },
    {
      title: '操作',
      width: 180,
      render: (_: unknown, row: RecycleRow) => (
        <Space>
          <Button size="mini" onClick={() => restore(row.id)}>
            恢复
          </Button>
          <Popconfirm title="彻底删除后不可恢复，确认？" onOk={() => purge(row.id)}>
            <Button size="mini" status="danger">
              彻底删除
            </Button>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>凭证回收站</Typography.Title>
      <Typography.Text type="secondary">
        在台账里删除的凭证会进入这里，可恢复或彻底删除。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Tag color={rows.length ? 'orange' : 'green'}>回收站内 {rows.length} 张</Tag>
        </Space>
        <Table
          rowKey="id"
          loading={loading}
          columns={columns as any}
          data={rows}
          pagination={{ pageSize: 20 }}
        />
      </Card>
    </div>
  );
}
