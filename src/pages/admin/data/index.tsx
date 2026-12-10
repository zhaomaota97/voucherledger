import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { getToken } from '@/utils/auth';

interface BackupRow {
  name: string;
  bytes: number;
  created_at: string;
}

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/admin${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  if (!res.ok) throw new Error((await res.text()) || `失败 ${res.status}`);
  return (await res.json()) as T;
}

export default function AdminData() {
  const [rows, setRows] = useState<BackupRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    api<{ items: BackupRow[] }>('/backups')
      .then((r) => setRows(r.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const create = async () => {
    try {
      const r = await api<{ name: string; bytes: number }>('/backups', { method: 'POST' });
      Message.success(`已生成备份 ${r.name}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const download = (name: string) => {
    // 走带 token 的 fetch 再触发浏览器下载
    api<any>(`/backups/${name}`)
      .then((data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch((e) => Message.error(String(e.message)));
  };

  const columns = [
    { title: '备份文件', dataIndex: 'name' },
    {
      title: '大小',
      dataIndex: 'bytes',
      width: 120,
      render: (v: number) => `${(v / 1024).toFixed(1)} KB`,
    },
    { title: '生成时间', dataIndex: 'created_at', width: 200 },
    {
      title: '操作',
      width: 120,
      render: (_: unknown, r: BackupRow) => <a onClick={() => download(r.name)}>下载</a>,
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>数据管理</Typography.Title>
      <Typography.Text type="secondary">
        导出全量数据快照（凭证 + 分录 + 期初），可用于迁移或灾备。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={create}>
            立即备份
          </Button>
          <Tag color="arcoblue">共 {rows.length} 份</Tag>
        </Space>
        <Table rowKey="name" loading={loading} columns={columns as any} data={rows} pagination={false} />
      </Card>
    </div>
  );
}
