import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconRefresh } from '@arco-design/web-react/icon';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { enterpriseApi } from '@/utils/apiClient';

/**
 * 数据同步：金蝶账套是活数据，本地是「最近一次同步的快照」。
 * 同步动作需要在能访问金蝶的电脑上跑脚本（浏览器会话），这里展示同步状态并提供保护动作。
 */
export default function SyncCenterPage() {
  const { enterprise } = useEnterprise() as any;
  const history = useHistory();
  const [status, setStatus] = useState<any>(null);
  const [snapshots, setSnapshots] = useState<any[]>([]);
  const [busy, setBusy] = useState('');

  const load = () => {
    enterpriseApi
      .setting('sync-status')
      .then((res: any) => setStatus(res?.value || null))
      .catch(() => setStatus(null));
    enterpriseApi
      .snapshots()
      .then((res: any) => setSnapshots(res.items || []))
      .catch(() => setSnapshots([]));
  };
  useEffect(load, []);

  const createSnapshot = async () => {
    setBusy('snap');
    try {
      const res: any = await enterpriseApi.createSnapshot();
      Message.success(`已创建恢复点 ${res.name}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };

  const periods = status?.periods || {};
  const rows = Object.keys(periods)
    .sort()
    .map((p) => ({ key: p, period: p, ...(periods[p] || {}) }));

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>数据同步</Typography.Title>
      <Typography.Text type="secondary">
        金蝶账套是「活数据」，本地数据是同步时刻的快照。需要最新数据时，在能登录金蝶的电脑上执行同步脚本即可。
      </Typography.Text>

      <Alert
        style={{ marginTop: 12 }}
        type="info"
        content="同步脚本会先核对「借方合计」与金蝶基准值，不一致会拒绝写入，避免误覆盖。同步完成后建议顺手创建一个恢复点。"
      />

      <Card style={{ marginTop: 12 }} title="最近同步" extra={<Button size="small" icon={<IconRefresh />} onClick={load}>刷新</Button>}>
        {status ? (
          <Space direction="vertical" size={6}>
            <Typography.Text>
              同步时间：<Tag color="arcoblue">{status.lastSyncAt || '—'}</Tag>
              最近期间：<Tag>{status.lastPeriod || '—'}</Tag>
              账套凭证：<Tag>{status.vouchers ?? '—'} 张</Tag>
            </Typography.Text>
            <Typography.Text type="secondary">最近一次同步覆盖的期间：{status.lastPeriods || '—'}</Typography.Text>
          </Space>
        ) : (
          <Typography.Text type="secondary">还没有同步记录（或尚未执行过同步脚本）。</Typography.Text>
        )}
        {rows.length > 0 && (
          <Table
            style={{ marginTop: 12 }}
            rowKey="key"
            size="small"
            pagination={false}
            data={rows}
            columns={[
              { title: '期间', dataIndex: 'period', width: 120 },
              { title: '凭证数', dataIndex: 'vouchers', width: 110 },
              { title: '借方合计', dataIndex: 'debit', width: 160, align: 'right' },
              { title: '同步时间', dataIndex: 'syncedAt' },
            ]}
          />
        )}
      </Card>

      <Card style={{ marginTop: 16 }} title="如何同步">
        <Typography.Paragraph type="secondary">在能访问金蝶的 Windows 电脑上（已配置好 Selenium 与账无忧登录态）执行：</Typography.Paragraph>
        <pre style={{ background: '#f7f8fa', padding: 12, borderRadius: 4, fontSize: 12.5 }}>
{`# 同步单个期间（会自动校验借方合计）
python sync_period_safe.py 202611 --apply

# 依次同步多个月份
python sync_all.py 202601 202611`}
        </pre>
        <Typography.Paragraph type="secondary">
          同步完成后，页面上的「最近同步」会自动更新；如需回滚，到「备份与恢复」选择历史快照恢复。
        </Typography.Paragraph>
      </Card>

      <Card style={{ marginTop: 16 }} title="数据保护">
        <Space>
          <Button type="primary" loading={busy === 'snap'} onClick={createSnapshot}>
            立即创建恢复点
          </Button>
          <Button onClick={() => history.push('/bookkeeping/backup')}>前往备份与恢复</Button>
          <Typography.Text type="secondary">当前共 {snapshots.length} 个快照</Typography.Text>
        </Space>
      </Card>
    </div>
  );
}
