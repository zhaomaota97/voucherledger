import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, InputNumber, Message, Table, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应金蝶「设置 → 现金流量初始金额」 */
const ITEMS = [
  '销售产成品、商品、提供劳务收到的现金',
  '收到其他与经营活动有关的现金',
  '购买原材料、商品、接受劳务支付的现金',
  '支付的职工薪酬',
  '支付的税费',
  '支付其他与经营活动有关的现金',
];

export default function CashflowOpeningPage() {
  const [values, setValues] = useState<Record<string, number>>({});
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    enterpriseApi
      .setting('cashflow-opening')
      .then((res: any) => {
        if (res.value && typeof res.value === 'object') setValues(res.value);
      })
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  }, []);

  const save = async () => {
    try {
      await enterpriseApi.saveSetting('cashflow-opening', values);
      Message.success('已保存');
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>现金流量初始金额</Typography.Title>
      <Typography.Text type="secondary">对应账簿「设置 → 现金流量初始金额」，用于现金流量表年初数。</Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="item"
          pagination={false}
          loading={loading}
          data={ITEMS.map((item) => ({ item, amount: values[item] || 0 }))}
          columns={[
            { title: '项目', dataIndex: 'item' },
            {
              title: '初始金额',
              dataIndex: 'amount',
              width: 220,
              align: 'right',
              render: (v: number, row: any) => (
                <InputNumber
                  value={v}
                  precision={2}
                  style={{ width: 180 }}
                  onChange={(n) => setValues({ ...values, [row.item]: Number(n) || 0 })}
                />
              ),
            },
          ]}
        />
        <div style={{ marginTop: 12 }}>
          <Button type="primary" onClick={save}>
            保存
          </Button>
        </div>
      </Card>
    </div>
  );
}
