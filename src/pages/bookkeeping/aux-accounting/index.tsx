import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Input, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应金蝶「设置 → 辅助核算」 */
const DEFAULTS = [
  { code: '01', name: '客户', enabled: true },
  { code: '02', name: '供应商', enabled: true },
  { code: '03', name: '职员', enabled: true },
  { code: '04', name: '部门', enabled: true },
  { code: '05', name: '项目', enabled: false },
  { code: '06', name: '存货', enabled: false },
];

export default function AuxAccountingPage() {
  const [items, setItems] = useState<any[]>(DEFAULTS);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .setting('aux')
      .then((res: any) => {
        if (Array.isArray(res.value) && res.value.length) setItems(res.value);
      })
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };
  useEffect(load, []);

  const save = async (next: any[]) => {
    setItems(next);
    try {
      await enterpriseApi.saveSetting('aux', next);
      Message.success('已保存');
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const add = () => {
    const v = name.trim();
    if (!v) return;
    if (items.some((i) => i.name === v)) {
      Message.warning('该辅助核算已存在');
      return;
    }
    save([...items, { code: String(items.length + 1).padStart(2, '0'), name: v, enabled: true }]);
    setName('');
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>辅助核算</Typography.Title>
      <Typography.Text type="secondary">对应账簿「设置 → 辅助核算」。启用的类别可在科目上挂接，用于按客户/供应商/职员等维度出账。</Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Input placeholder="新增辅助核算类别" value={name} onChange={setName} style={{ width: 220 }} allowClear />
          <Button type="primary" icon={<IconPlus />} onClick={add}>
            新增
          </Button>
          <Button onClick={load} loading={loading}>
            刷新
          </Button>
        </Space>
        <Table
          rowKey="code"
          pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
          data={items}
          columns={[
            { title: '编码', dataIndex: 'code', width: 100 },
            { title: '名称', dataIndex: 'name' },
            {
              title: '状态',
              dataIndex: 'enabled',
              width: 120,
              render: (v: boolean, row: any) => (
                <Tag color={v ? 'green' : 'gray'} style={{ cursor: 'pointer' }}>
                  <span onClick={() => save(items.map((i) => (i.code === row.code ? { ...i, enabled: !v } : i)))}>
                    {v ? '已启用' : '未启用'}
                  </span>
                </Tag>
              ),
            },
            {
              title: '操作',
              width: 100,
              render: (_: any, row: any) => (
                <a onClick={() => save(items.filter((i) => i.code !== row.code))}>
                  <IconDelete /> 删除
                </a>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
