import React, { useState } from 'react';
import { Button, Card, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { createBackup, pullRemoteState, pushRemoteState } from '@/bookkeeping/remote';

/** 对应账簿「设置 → 备份与恢复」 */
export default function BackupPage() {
  const [busy, setBusy] = useState('');
  const [lastBackup, setLastBackup] = useState('');

  const exportNow = async () => {
    setBusy('export');
    try {
      const state = await pullRemoteState();
      if (!state) throw new Error('服务端没有可导出的账套数据');
      const blob = new Blob([JSON.stringify(state, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `账套备份-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      Message.success('已导出账套 JSON');
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };

  const importNow = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      setBusy('import');
      try {
        const text = await file.text();
        const state = JSON.parse(text);
        if (!state?.dataByEnterprise) throw new Error('文件格式不对，缺少 dataByEnterprise');
        const ok = await pushRemoteState(state);
        if (!ok) throw new Error('写入服务端失败');
        Message.success('恢复成功，页面即将刷新');
        setTimeout(() => window.location.reload(), 800);
      } catch (e) {
        Message.error(String((e as Error).message));
      } finally {
        setBusy('');
      }
    };
    input.click();
  };

  const snapshot = async () => {
    setBusy('snapshot');
    try {
      const name = await createBackup();
      if (!name) throw new Error('创建快照失败');
      setLastBackup(name);
      Message.success(`已创建服务端快照 ${name}`);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy('');
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>备份与恢复</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 备份与恢复」：导出整包账套、从文件恢复、在服务端打快照。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space wrap>
          <Button type="primary" loading={busy === 'export'} onClick={exportNow}>
            导出账套 JSON
          </Button>
          <Button loading={busy === 'import'} onClick={importNow}>
            从文件恢复
          </Button>
          <Button loading={busy === 'snapshot'} onClick={snapshot}>
            服务端快照
          </Button>
          {lastBackup && <Tag color="green">最近快照：{lastBackup}</Tag>}
        </Space>

        <Table
          style={{ marginTop: 16 }}
          pagination={false}
          rowKey="item"
          data={[
            { item: '导出账套', detail: '把凭证、发票、期初、科目等整包导出为 JSON，可离线保存' },
            { item: '从文件恢复', detail: '上传 JSON 覆盖当前账套（会整包替换，请先导出备份）' },
            { item: '服务端快照', detail: '在服务器上留一份时间点副本，误操作后可回滚' },
          ]}
          columns={[
            { title: '能力', dataIndex: 'item', width: 160 },
            { title: '说明', dataIndex: 'detail' },
          ]}
        />
      </Card>
    </div>
  );
}
