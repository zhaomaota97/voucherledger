import React, { useEffect, useState } from 'react';
import { Button, Card, Table, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应金蝶「设置 → 操作日志」 */
export default function OpLogsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .audit(300)
      .then((res: any) => setRows(res.items || []))
      .catch(() => setRows([]))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>操作日志</Typography.Title>
      <Typography.Text type="secondary">对应账簿「设置 → 操作日志」，记录账套内的关键操作。</Typography.Text>
      <Card style={{ marginTop: 12 }}>
        <Button onClick={load} loading={loading} style={{ marginBottom: 12 }}>
          刷新
        </Button>
        <Table
          rowKey="id"
          pagination={{ pageSize: 20 }}
          loading={loading}
          data={rows}
          columns={[
            { title: '时间', dataIndex: 'created_at', width: 200 },
            { title: '操作', dataIndex: 'action', width: 220, render: (v: string) => <Tag color="arcoblue">{v}</Tag> },
            { title: '对象', dataIndex: 'target' },
          ]}
        />
      </Card>
    </div>
  );
}
