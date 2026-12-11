import React, { useMemo } from 'react';
import { Card, Table, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { buildCashFlow } from '@/bookkeeping/cashflow';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 对应账簿「报表 → 简易现金流量表」：把现金流量表压成常用 10 行 */
export default function SimpleCashFlowPage() {
  const { data, opening, accounts } = useEnterprise();

  const rows = useMemo(() => {
    const full = buildCashFlow((data as any).vouchers || [], opening as any, accounts as any);
    const get = (name: string) => full.find((r: any) => r.name.includes(name))?.current || 0;
    const sale = get('销售商品、提供劳务收到的现金');
    const otherIn = get('收到其他与经营活动有关的现金');
    const buy = get('购买商品、接受劳务支付的现金');
    const payroll = get('支付给职工以及为职工支付的现金');
    const tax = get('支付的各项税费');
    const otherOut = get('支付其他与经营活动有关的现金');
    const invest = get('投资活动产生的现金流量净额');
    const finance = get('筹资活动产生的现金流量净额');
    const net = Math.round((sale + otherIn + buy + payroll + tax + otherOut + invest + finance) * 100) / 100;
    const openingCash = get('加：期初现金及现金等价物余额') || 0;
    return [
      { name: '销售产成品、商品、提供劳务收到的现金', value: sale, indent: 1 },
      { name: '收到其他与经营活动有关的现金', value: otherIn, indent: 1 },
      { name: '购买原材料、商品、接受劳务支付的现金', value: buy, indent: 1 },
      { name: '支付的职工薪酬', value: payroll, indent: 1 },
      { name: '支付的税费', value: tax, indent: 1 },
      { name: '支付其他与经营活动有关的现金', value: otherOut, indent: 1 },
      { name: '投资活动产生的现金流量净额', value: invest, indent: 0 },
      { name: '筹资活动产生的现金流量净额', value: finance, indent: 0 },
      { name: '现金净增加额', value: net, indent: 0, bold: true },
      { name: '加：期初现金余额', value: openingCash, indent: 1 },
      { name: '期末现金余额', value: Math.round((openingCash + net) * 100) / 100, indent: 0, bold: true },
    ];
  }, [data, opening, accounts]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>简易现金流量表</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「报表 → 简易现金流量表」：把直接法现金流量表压缩成会计最常用的几行。
      </Typography.Text>
      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="name"
          pagination={false}
          data={rows}
          columns={[
            {
              title: '项目',
              dataIndex: 'name',
              render: (v: string, r: any) => <span style={{ paddingLeft: (r.indent || 0) * 16, fontWeight: r.bold ? 600 : 400 }}>{v}</span>,
            },
            { title: '金额', dataIndex: 'value', align: 'right', render: (v: number) => money(v) },
          ]}
          summary={() => {
            const bad = rows.some((r) => !Number.isFinite(r.value));
            return <div style={{ textAlign: 'right' }}>{bad ? <Tag color="red">含异常值</Tag> : <Tag color="green">已生成</Tag>}</div>;
          }}
        />
      </Card>
    </div>
  );
}
