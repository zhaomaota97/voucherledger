import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Card, Select, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { computeTrialBalance, computeBalanceSheetByAccounts, computeIncomeByAccounts } from '@/bookkeeping/statements';

const money = (v: number | null | undefined) =>
  v == null ? '—' : Number(v).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const CASH_PREFIXES = ['1001', '1002', '1012'];

export default function ReportComparePage() {
  const { enterprise, data, opening, accounts, period, allData } = useEnterprise();
  const [cloud, setCloud] = useState<Record<string, any>>({});
  const [periodKey, setPeriodKey] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    enterpriseApi
      .cloudReports()
      .then((res) => {
        const items = (res as any).items || {};
        setCloud(items);
        const key = (period?.key || '').slice(0, 7);
        if (key && items[key.replace('-', '')]) setPeriodKey(key.replace('-', ''));
      })
      .catch((e) => setError(String(e.message || e)));
  }, []);

  const periods = useMemo(() => Object.keys(cloud).sort().reverse(), [cloud]);

  const local = useMemo(() => {
    if (!enterprise) return null;
    const vouchers = (data as any).vouchers || [];
    const trial = computeTrialBalance(vouchers as any, opening as any);
    const cash = trial
      .filter((row: any) => CASH_PREFIXES.some((p) => String(row.code || '').startsWith(p)))
      .reduce((sum: number, row: any) => sum + ((row.endingDebit || 0) - (row.endingCredit || 0)), 0);

    // 本年累计：当年 1 月到当前期间的全部凭证
    const key = period?.key || '';
    const year = key.slice(0, 4) || '2026';
    const month = Number(key.slice(5, 7) || 12);
    const all = (allData?.[enterprise.id]?.vouchers as any[]) || [];
    const ytdVouchers = all.filter((v: any) => {
      const d = String(v.date || '');
      return d.startsWith(year) && Number(d.slice(5, 7) || 0) <= month;
    });

    const balance = computeBalanceSheetByAccounts(vouchers as any, opening as any, accounts as any);
    const income = computeIncomeByAccounts(ytdVouchers as any, accounts as any);
    return {
      cash: Math.round(cash * 100) / 100,
      assetTotal: balance.assetTotal,
      liabilityTotal: balance.liabilityTotal,
      equityTotal: balance.equityTotal,
      revenue: income.revenue,
      netProfit: income.netProfit,
      balanced: balance.balanced,
    };
  }, [enterprise, data, opening, accounts, allData, period]);

  const rows = useMemo(() => {
    const c = cloud[periodKey] || {};
    const defs: { key: string; label: string }[] = [
      { key: 'cash', label: '货币资金' },
      { key: 'assetTotal', label: '资产总计' },
      { key: 'liabilityTotal', label: '负债合计' },
      { key: 'equityTotal', label: '所有者权益合计' },
      { key: 'revenue', label: '营业收入（本年累计）' },
      { key: 'netProfit', label: '净利润（本年累计）' },
    ];
    return defs.map((d) => {
      const ours = local ? (local as any)[d.key] : null;
      const theirs = typeof c[d.key] === 'number' ? c[d.key] : null;
      const diff = ours != null && theirs != null ? Math.round((ours - theirs) * 100) / 100 : null;
      return {
        key: d.key,
        label: d.label,
        ours,
        theirs,
        diff,
        ok: diff != null && Math.abs(diff) < 0.01,
      };
    });
  }, [cloud, periodKey, local]);

  const cloudTotals = cloud[periodKey] || {};
  const cloudUnbalanced =
    typeof cloudTotals.assetTotal === 'number' && typeof cloudTotals.liabilityEquityTotal === 'number'
      ? Math.round((cloudTotals.assetTotal - cloudTotals.liabilityEquityTotal) * 100) / 100
      : null;

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>报表比对</Typography.Title>
      <Typography.Text type="secondary">
        用账无忧导出的月度报表作为基线，和本系统用凭证重算的结果逐项对照。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space>
          <span>期间：</span>
          <Select value={periodKey} onChange={setPeriodKey} style={{ width: 160 }}>
            {periods.map((p) => (
              <Select.Option key={p} value={p}>
                {p.slice(0, 4)}-{p.slice(4)}
              </Select.Option>
            ))}
          </Select>
          {local && (
            <Tag color={local.balanced ? 'green' : 'red'}>
              本地资产负债表{local.balanced ? '平衡' : '不平衡'}
            </Tag>
          )}
          {cloudUnbalanced != null && (
            <Tag color={Math.abs(cloudUnbalanced) < 0.01 ? 'green' : 'orange'}>
              云端资产 - 负债权益 = {money(cloudUnbalanced)}
            </Tag>
          )}
        </Space>
      </Card>

      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="key"
          pagination={false}
          data={rows}
          columns={[
            { title: '项目', dataIndex: 'label', width: 220 },
            { title: '本系统', dataIndex: 'ours', align: 'right', render: (v: number) => money(v) },
            { title: '账无忧', dataIndex: 'theirs', align: 'right', render: (v: number) => money(v) },
            { title: '差异', dataIndex: 'diff', align: 'right', render: (v: number) => money(v) },
            {
              title: '状态',
              width: 100,
              render: (_: unknown, r: any) =>
                r.diff == null ? <Tag>无基线</Tag> : r.ok ? <Tag color="green">一致</Tag> : <Tag color="red">不一致</Tag>,
            },
          ]}
        />
      </Card>

      <Alert
        style={{ marginTop: 12 }}
        type="info"
        content="说明：账无忧自身的资产负债表在该账套存在取数公式问题（资产总计未包含货币资金），出现差异时请以凭证重算结果为准。"
      />
    </div>
  );
}
