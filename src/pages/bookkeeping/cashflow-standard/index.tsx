import React, { useMemo } from 'react';
import { Card, Tag, Table, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { buildCashFlow } from '@/bookkeeping/cashflow';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 对应账簿「报表 → 标准现金流量表」：完整项目 + 补充资料占位 */
export default function StandardCashFlowPage() {
  const { data, opening, accounts } = useEnterprise();

  const { rows, balanced } = useMemo(() => {
    const full = buildCashFlow((data as any).vouchers || [], opening as any, accounts as any);
    const ending = full.find((r: any) => r.name.includes('期末现金及现金等价物余额'))?.current || 0;
    const openingRow = full.find((r: any) => r.name.includes('期初现金及现金等价物余额'))?.current || 0;
    const increase = full.find((r: any) => r.name.includes('净增加额'))?.current || 0;
    return { rows: full, balanced: Math.abs(openingRow + increase - ending) < 0.005 };
  }, [data, opening, accounts]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>标准现金流量表</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「报表 → 标准现金流量表」：含经营活动/投资活动/筹资活动三类明细与净额。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Tag color={balanced ? 'green' : 'red'} style={{ marginBottom: 12 }}>
          {balanced ? '期初 + 净增加 = 期末，勾稽通过' : '勾稽不通过'}
        </Tag>
        <Table
          rowKey="name"
          pagination={false}
          data={rows}
          columns={[
            {
              title: '项目',
              dataIndex: 'name',
              render: (v: string, r: any) => (
                <span style={{ paddingLeft: (r.indent || 0) * 16, fontWeight: r.bold ? 600 : 400 }}>{v}</span>
              ),
            },
            { title: '本月金额', dataIndex: 'current', align: 'right', render: (v: number) => money(v) },
            { title: '本年累计', dataIndex: 'ytd', align: 'right', render: (v: number) => money(v) },
          ]}
        />
      </Card>
    </div>
  );
}
