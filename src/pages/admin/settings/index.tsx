import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Message, Space, Typography } from '@arco-design/web-react';
import { adminApi } from '@/utils/adminApi';

export default function AdminSettings() {
  const [items, setItems] = useState<Record<string, unknown>>({});
  const [error, setError] = useState('');
  const [key, setKey] = useState('tax_period');
  const [value, setValue] = useState('');

  const load = () => {
    adminApi
      .settings()
      .then((res) => setItems(res.items || {}))
      .catch((e) => setError(String(e.message || e)));
  };

  useEffect(load, []);

  const save = async () => {
    let parsed: Record<string, unknown>;
    try {
      parsed = value ? JSON.parse(value) : {};
    } catch {
      Message.error('值必须是合法 JSON，例如 {"label":"2026-11"}');
      return;
    }
    try {
      await adminApi.putSetting(key, parsed);
      Message.success('已保存');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>系统设置</Typography.Title>
      {error && <Alert type="error" content={error} style={{ marginBottom: 12 }} />}
      <Card title="新增 / 覆盖一项设置">
        <Space direction="vertical" style={{ width: '100%' }}>
          <Input placeholder="键名，如 tax_period" value={key} onChange={setKey} />
          <Input.TextArea
            placeholder='JSON 值，如 {"label":"2026-11"}'
            value={value}
            onChange={setValue}
            autoSize={{ minRows: 3 }}
          />
          <Button type="primary" onClick={save}>
            保存
          </Button>
        </Space>
      </Card>
      <Card style={{ marginTop: 16 }} title="当前设置">
        <pre style={{ maxHeight: 400, overflow: 'auto' }}>
          {JSON.stringify(items, null, 2)}
        </pre>
      </Card>
    </div>
  );
}
