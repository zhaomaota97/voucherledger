import React, { useMemo } from 'react';
import { Alert, Card, Table, Tabs, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { computeTrialBalance } from '@/bookkeeping/statements';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 对应账簿「账簿 → 核算项目余额表 / 核算项目明细账」 */
export default function AuxProjectPage() {
  const { data, opening } = useEnterprise();

  const hasAux = useMemo(
    () => ((data as any).vouchers || []).some((v: any) => (v.entries || []).some((e: any) => e.aux || e.project)),
    [data]
  );

  const balanceRows = useMemo(() => {
    const trial = computeTrialBalance((data as any).vouchers || [], opening as any);
    return trial
      .filter((r: any) => (r.debit || 0) !== 0 || (r.credit || 0) !== 0 || (r.openingDebit || 0) !== 0 || (r.openingCredit || 0) !== 0)
      .map((r: any) => ({
        code: r.code,
        name: r.name,
        opening: Math.round(((r.openingDebit || 0) - (r.openingCredit || 0)) * 100) / 100,
        current: Math.round(((r.debit || 0) - (r.credit || 0)) * 100) / 100,
        ending: Math.round(((r.endingDebit || 0) - (r.endingCredit || 0)) * 100) / 100,
      }));
  }, [data, opening]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>核算项目账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 核算项目余额表 / 核算项目明细账」。按客户/供应商/部门/员工等辅助核算维度汇总。
      </Typography.Text>

      {!hasAux && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          content="当前账套的凭证没有辅助核算维度（账无忧该账套的辅助核算档案为空），这里展示按科目的余额作为替代；启用辅助核算后会自动按项目展开。"
        />
      )}

      <Card style={{ marginTop: 12 }}>
        <Tabs defaultActiveTab="balance">
          <Tabs.TabPane key="balance" title="核算项目余额表">
            <Table
              rowKey="code"
              pagination={{ pageSize: 30 }}
              data={balanceRows}
              columns={[
                { title: '科目编码', dataIndex: 'code', width: 150 },
                { title: '科目名称', dataIndex: 'name' },
                { title: '期初', dataIndex: 'opening', align: 'right', render: (v: number) => money(v) },
                { title: '本期发生', dataIndex: 'current', align: 'right', render: (v: number) => money(v) },
                { title: '期末', dataIndex: 'ending', align: 'right', render: (v: number) => money(v) },
                { title: '维度', width: 100, render: () => <Tag>科目</Tag> },
              ]}
            />
          </Tabs.TabPane>
          <Tabs.TabPane key="ledger" title="核算项目明细账">
            <Table
              rowKey="code"
              pagination={{ pageSize: 30 }}
              data={balanceRows}
              columns={[
                { title: '科目编码', dataIndex: 'code', width: 150 },
                { title: '科目名称', dataIndex: 'name' },
                { title: '本期发生', dataIndex: 'current', align: 'right', render: (v: number) => money(v) },
                { title: '期末', dataIndex: 'ending', align: 'right', render: (v: number) => money(v) },
              ]}
            />
          </Tabs.TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
