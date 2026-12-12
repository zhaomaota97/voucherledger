import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Message, Popconfirm, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconRefresh } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { pushRemoteState, pullRemoteState } from '@/bookkeeping/remote';

/**
 * 设置 → 备份与恢复（快照）
 * 金蝶导出的原始数据以「快照」形式固化：创建后只增不改；
 * 开发/测试可以随意改数据，随时一键恢复到任一快照。
 */
export default function BackupPage() {
  const { enterprise } = useEnterprise() as any;
  const [items, setItems] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');

  const load = () => {
    setLoading(true);
    enterpriseApi
      .snapshots()
      .then((res: any) => setItems(res.items || []))
      .catch((e: any) => Message.error(String(e.message || e)))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const create = async (kind: 'manual' | 'baseline' = 'manual') => {
    setBusy(kind);
    try {
      const res: any = await enterpriseApi.createSnapshot(kind);
      Message.success(`已创建快照 ${res.name}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };

  const restore = async (name: string) => {
    setBusy(name);
    try {
      const res: any = await enterpriseApi.restoreSnapshot(name);
      Message.success(`已恢复到 ${name}（恢复前已自动备份为 ${res.safety_snapshot}）`);
      // 恢复后把服务端最新状态拉回本地，避免页面还显示旧数据
      const state = await pullRemoteState();
      if (state) await pushRemoteState(state);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };

  const download = (name: string) => {
    const token = localStorage.getItem('token') || '';
    const url = `/api/enterprises/${enterprise?.id}/snapshots/${encodeURIComponent(name)}`;
    fetch(url, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => r.blob())
      .then((blob) => {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
      })
      .catch(() => Message.error('下载失败'));
  };

  const size = (bytes: number) =>
    bytes > 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(2)} MB` : `${Math.round(bytes / 1024)} KB`;

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>备份与恢复</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 备份与恢复」。快照会固化金蝶导出的原始数据（凭证、科目、期初、附件关联、账套设置），
        创建后只增不改；开发测试期间可以随意修改数据，随时从这里一键还原。
      </Typography.Text>

      <Alert
        style={{ marginTop: 12 }}
        type="info"
        content="恢复前系统会自动生成一份「恢复前快照」（文件名含 before-restore），即使点错也能再恢复回来。"
      />

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" loading={busy === 'manual'} onClick={() => create('manual')}>
            立即创建快照
          </Button>
          <Button loading={busy === 'baseline'} onClick={() => create('baseline')}>
            创建基线快照
          </Button>
          <Button icon={<IconRefresh />} onClick={load} loading={loading}>
            刷新
          </Button>
          <Typography.Text type="secondary">共 {items.length} 个快照</Typography.Text>
        </Space>
        <Table
          rowKey="name"
          pagination={{ pageSize: 20 }}
          loading={loading}
          data={items}
          columns={[
            { title: '快照文件', dataIndex: 'name' },
            { title: '创建时间', dataIndex: 'created_at', width: 190 },
            {
              title: '内容',
              dataIndex: 'counts',
              width: 260,
              render: (c: any) =>
                c ? (
                  <Space size={6}>
                    <Tag color="arcoblue">{c.vouchers} 张凭证</Tag>
                    <Tag>{c.accounts} 科目</Tag>
                    <Tag>{c.attachments} 附件</Tag>
                  </Space>
                ) : (
                  '—'
                ),
            },
            { title: '大小', dataIndex: 'bytes', width: 110, render: (v: number) => size(v) },
            {
              title: '操作',
              width: 220,
              render: (_: any, row: any) => (
                <Space>
                  <a onClick={() => download(row.name)}>下载</a>
                  <Popconfirm
                    title={`恢复到 ${row.name}？`}
                    content="当前数据会被快照内容覆盖（覆盖前会自动备份）。"
                    onOk={() => restore(row.name)}
                  >
                    <a style={{ color: '#f53f3f' }}>
                      {busy === row.name ? '恢复中…' : '恢复到此快照'}
                    </a>
                  </Popconfirm>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
