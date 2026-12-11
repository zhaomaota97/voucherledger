import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应账簿「设置 → 凭证字」 */
export default function VoucherWordsPage() {
  const [items, setItems] = useState<any[]>([{ name: '记', title: '记账凭证', default: true }]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .voucherWords()
      .then((res) => setItems(res.items?.length ? res.items : [{ name: '记', title: '记账凭证', default: true }]))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const save = async () => {
    const clean = items.filter((i) => (i.name || '').trim());
    if (!clean.length) {
      Message.error('至少要有一个凭证字');
      return;
    }
    try {
      await enterpriseApi.saveVoucherWords(clean);
      Message.success('已保存');
      setItems(clean);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>凭证字</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 凭证字」。凭证号形如「记-202611-001」，前半段就是这里的凭证字。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={save}>
            保存
          </Button>
          <Button icon={<IconPlus />} onClick={() => setItems([...items, { name: '', title: '', default: false }])}>
            新增凭证字
          </Button>
          <Tag color="arcoblue">共 {items.length} 个</Tag>
        </Space>
        <Table
          rowKey={(r: any) => r.name + r.title}
          loading={loading}
          pagination={false}
          data={items}
          columns={[
            {
              title: '凭证字',
              dataIndex: 'name',
              width: 140,
              render: (v: string, _: any, idx: number) => (
                <Input
                  value={v}
                  maxLength={4}
                  onChange={(nv) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], name: nv };
                    setItems(next);
                  }}
                />
              ),
            },
            {
              title: '打印标题',
              dataIndex: 'title',
              render: (v: string, _: any, idx: number) => (
                <Input
                  value={v}
                  onChange={(nv) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], title: nv };
                    setItems(next);
                  }}
                />
              ),
            },
            {
              title: '默认',
              dataIndex: 'default',
              width: 100,
              render: (v: boolean, _: any, idx: number) =>
                v ? (
                  <Tag color="green">默认</Tag>
                ) : (
                  <a
                    onClick={() => {
                      const next = items.map((it, i) => ({ ...it, default: i === idx }));
                      setItems(next);
                    }}
                  >
                    设为默认
                  </a>
                ),
            },
            {
              title: '',
              width: 60,
              render: (_: any, __: any, idx: number) => (
                <Button
                  type="text"
                  icon={<IconDelete />}
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                />
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
