import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { getToken } from '@/utils/auth';

export default function AttachmentsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .attachments()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const open = async (row: any) => {
    try {
      const res = await fetch(row.url, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error(`打开失败 ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = row.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const columns = [
    { title: '文件名', dataIndex: 'filename' },
    {
      title: '类型',
      dataIndex: 'content_type',
      width: 180,
      render: (v: string) => <Tag>{v || '未知'}</Tag>,
    },
    {
      title: '大小',
      dataIndex: 'size_bytes',
      width: 110,
      render: (v: number) => `${((v || 0) / 1024).toFixed(1)} KB`,
    },
    {
      title: '是否挂到凭证',
      dataIndex: 'voucher_id',
      width: 130,
      render: (v: number | null) => (v ? <Tag color="green">已挂</Tag> : <Tag>未挂</Tag>),
    },
    {
      title: '操作',
      width: 100,
      render: (_: unknown, row: any) => <a onClick={() => open(row)}>下载</a>,
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>附件管理</Typography.Title>
      <Typography.Text type="secondary">
        从账无忧导出的 22 个附件（对账单/流水 xlsx）都在这里；发票影像可在「凭证册」里按组上传。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button onClick={load} loading={loading}>
            刷新
          </Button>
          <Tag color="arcoblue">共 {rows.length} 个</Tag>
        </Space>
        <Table rowKey="id" loading={loading} columns={columns as any} data={rows} pagination={{ pageSize: 20 }} />
      </Card>
    </div>
  );
}
