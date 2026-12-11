import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, InputNumber, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应账簿「设置 → 币别」 */
export default function CurrencyPage() {
  const [items, setItems] = useState<any[]>([{ code: 'RMB', name: '人民币', rate: 1, base: true }]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    (enterpriseApi as any)
      .currencies()
      .then((res: any) => setItems(res.items?.length ? res.items : [{ code: 'RMB', name: '人民币', rate: 1, base: true }]))
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const save = async () => {
    const clean = items.filter((i) => (i.code || '').trim());
    if (!clean.some((c) => c.base)) {
      Message.error('必须保留一个本位币');
      return;
    }
    try {
      await (enterpriseApi as any).saveCurrencies(clean);
      Message.success('已保存');
      setItems(clean);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>币别</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 币别」。本位币用于出报表，外币按汇率折算。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={save}>
            保存
          </Button>
          <Button
            icon={<IconPlus />}
            onClick={() => setItems([...items, { code: '', name: '', rate: 1, base: false }])}
          >
            新增币别
          </Button>
          <Tag color="arcoblue">共 {items.length} 个</Tag>
        </Space>
        <Table
          rowKey={(r: any) => `${r.code}-${items.indexOf(r)}`}
          loading={loading}
          pagination={false}
          data={items}
          columns={[
            {
              title: '币种编码',
              dataIndex: 'code',
              width: 150,
              render: (v: string, _: any, idx: number) => (
                <Input
                  value={v}
                  maxLength={8}
                  onChange={(nv) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], code: nv.toUpperCase() };
                    setItems(next);
                  }}
                />
              ),
            },
            {
              title: '币种名称',
              dataIndex: 'name',
              render: (v: string, _: any, idx: number) => (
                <Input
                  value={v}
                  onChange={(nv) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], name: nv };
                    setItems(next);
                  }}
                />
              ),
            },
            {
              title: '汇率',
              dataIndex: 'rate',
              width: 160,
              render: (v: number, _: any, idx: number) => (
                <InputNumber
                  value={v}
                  precision={4}
                  min={0}
                  onChange={(nv) => {
                    const next = [...items];
                    next[idx] = { ...next[idx], rate: Number(nv) || 0 };
                    setItems(next);
                  }}
                  style={{ width: '100%' }}
                />
              ),
            },
            {
              title: '本位币',
              dataIndex: 'base',
              width: 110,
              render: (v: boolean, _: any, idx: number) =>
                v ? (
                  <Tag color="green">本位币</Tag>
                ) : (
                  <a
                    onClick={() => {
                      setItems(items.map((it, i) => ({ ...it, base: i === idx })));
                    }}
                  >
                    设为本位币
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
