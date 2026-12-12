import React, { useMemo } from 'react';
import { Card, Table, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import PeriodPicker from '@/components/PeriodPicker';
import { useQueryPeriod } from '@/bookkeeping/period-scope';
import { computeTrialBalance } from '@/bookkeeping/statements';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 对应账簿「报表 → 纳税一览表」：按税种科目汇总本期与本年累计发生额 */
export default function TaxOverviewPage() {
  const { enterprise, data, opening, accounts, allData, period } = useEnterprise();

  const rows = useMemo(() => {
    const current = (data as any).vouchers || [];
    const key = useQueryPeriod() || '';
    const year = key.slice(0, 4) || '2026';
    const month = Number(key.slice(5, 7) || 12);
    const all = (allData?.[enterprise?.id]?.vouchers as any[]) || [];
    const ytd = all.filter((v: any) => {
      const d = String(v.date || '');
      return d.startsWith(year) && Number(d.slice(5, 7) || 0) <= month;
    });

    const trial = computeTrialBalance(current as any, opening as any);
    const ytdTrial = computeTrialBalance(ytd as any, [] as any);

    const pick = (list: any[], match: (code: string, name: string) => boolean) =>
      list.filter((r: any) => match(String(r.code || ''), String(r.name || '')));

    const isTax = (code: string, name: string) =>
      code.startsWith('2221') || /应交税费|税金及附加|所得税费用|增值税|附加税/.test(name);

    const taxRows: any[] = [];
    const codes = new Set<string>();
    pick(trial, isTax).forEach((r: any) => codes.add(r.code));
    pick(ytdTrial, isTax).forEach((r: any) => codes.add(r.code));

    codes.forEach((code) => {
      const a = trial.find((r: any) => r.code === code);
      const b = ytdTrial.find((r: any) => r.code === code);
      taxRows.push({
        code,
        name: (a || b)?.name || '',
        current: Math.round(((a?.debit || 0) - (a?.credit || 0)) * 100) / 100,
        ytd: Math.round(((b?.debit || 0) - (b?.credit || 0)) * 100) / 100,
      });
    });
    return taxRows.sort((x, y) => x.code.localeCompare(y.code));
  }, [enterprise, data, opening, allData, period]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>纳税一览表</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「报表 → 纳税一览表」：按应交税费与税金类科目汇总本期和本年累计发生额（正数为计提/转出，负数为缴纳）。
      </Typography.Text>
      <div style={{ marginTop: 12 }}>
        <PeriodPicker />
      </div>

      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="code"
          pagination={false}
          data={rows}
          columns={[
            { title: '科目编码', dataIndex: 'code', width: 160 },
            { title: '税种科目', dataIndex: 'name' },
            { title: '本期发生', dataIndex: 'current', align: 'right', render: (v: number) => money(v) },
            { title: '本年累计', dataIndex: 'ytd', align: 'right', render: (v: number) => money(v) },
            {
              title: '方向',
              width: 90,
              render: (_: unknown, r: any) => (r.ytd >= 0 ? <Tag color="arcoblue">应交</Tag> : <Tag color="green">已缴</Tag>),
            },
          ]}
        />
      </Card>
    </div>
  );
}
