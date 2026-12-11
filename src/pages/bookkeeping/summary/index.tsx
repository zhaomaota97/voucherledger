import React, { useMemo } from 'react';
import { Card, Table, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 账无忧「账簿 → 凭证汇总表」：按期间汇总张数与借贷金额 */
export default function VoucherSummaryPage() {
  const { enterprise, allData } = useEnterprise();

  const rows = useMemo(() => {
    const all = (allData?.[enterprise?.id]?.vouchers as any[]) || [];
    const bucket = new Map<string, { count: number; debit: number; credit: number }>();
    all.forEach((v) => {
      const p = String(v.date || '').slice(0, 7);
      if (!p) return;
      const cur = bucket.get(p) || { count: 0, debit: 0, credit: 0 };
      cur.count += 1;
      (v.entries || []).forEach((e: any) => {
        cur.debit += Number(e.debit) || 0;
        cur.credit += Number(e.credit) || 0;
      });
      bucket.set(p, cur);
    });
    return Array.from(bucket.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, v]) => ({
        period,
        count: v.count,
        debit: Math.round(v.debit * 100) / 100,
        credit: Math.round(v.credit * 100) / 100,
        balanced: Math.abs(v.debit - v.credit) < 0.005,
      }));
  }, [enterprise, allData]);

  const total = rows.reduce(
    (acc, r) => ({ count: acc.count + r.count, debit: acc.debit + r.debit, credit: acc.credit + r.credit }),
    { count: 0, debit: 0, credit: 0 }
  );

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>凭证汇总表</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 凭证汇总表」：按会计期间汇总凭证张数与借贷发生额。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="period"
          pagination={false}
          data={rows}
          columns={[
            { title: '会计期间', dataIndex: 'period' },
            { title: '凭证张数', dataIndex: 'count', align: 'right' },
            { title: '借方合计', dataIndex: 'debit', align: 'right', render: (v: number) => money(v) },
            { title: '贷方合计', dataIndex: 'credit', align: 'right', render: (v: number) => money(v) },
            {
              title: '平衡',
              width: 100,
              render: (_: unknown, r: any) => (r.balanced ? <Tag color="green">平</Tag> : <Tag color="red">不平</Tag>),
            },
          ]}
          summary={() => (
            <div style={{ padding: '8px 0', textAlign: 'right' }}>
              合计：{total.count} 张 · 借 {money(total.debit)} / 贷 {money(total.credit)}
            </div>
          )}
        />
      </Card>
    </div>
  );
}
