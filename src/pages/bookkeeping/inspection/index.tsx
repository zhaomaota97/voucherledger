import React, { useMemo } from 'react';
import { Card, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { computeBalanceSheetByAccounts, computeTrialBalance } from '@/bookkeeping/statements';

/** 对应账簿「结账 → 检测报告」：跑一组体检项，给出通过/不通过 */
export default function InspectionPage() {
  const { data, opening, accounts, allData, enterprise } = useEnterprise();

  const checks = useMemo(() => {
    const vouchers = (data as any).vouchers || [];
    const all = (allData?.[enterprise?.id]?.vouchers as any[]) || [];
    const result: { name: string; ok: boolean; detail: string }[] = [];

    // 1. 全部凭证借贷平衡
    let unbalanced = 0;
    all.forEach((v: any) => {
      const d = (v.entries || []).reduce((s: number, e: any) => s + (Number(e.debit) || 0), 0);
      const c = (v.entries || []).reduce((s: number, e: any) => s + (Number(e.credit) || 0), 0);
      if (Math.abs(d - c) > 0.005) unbalanced += 1;
    });
    result.push({
      name: '全部凭证借贷平衡',
      ok: unbalanced === 0,
      detail: unbalanced === 0 ? `共 ${all.length} 张，全部平衡` : `${unbalanced} 张不平衡`,
    });

    // 2. 期初试算平衡
    const trial = computeTrialBalance(vouchers as any, opening as any);
    const openingDebit = trial.reduce((s: number, r: any) => s + (r.openingDebit || 0), 0);
    const openingCredit = trial.reduce((s: number, r: any) => s + (r.openingCredit || 0), 0);
    result.push({
      name: '期初试算平衡',
      ok: Math.abs(openingDebit - openingCredit) < 0.005,
      detail: `借 ${openingDebit.toFixed(2)} / 贷 ${openingCredit.toFixed(2)}`,
    });

    // 3. 资产负债表勾稽
    const balance = computeBalanceSheetByAccounts(vouchers as any, opening as any, accounts as any);
    result.push({
      name: '资产 = 负债 + 所有者权益',
      ok: balance.balanced,
      detail: balance.balanced ? '勾稽通过' : `差额 ${balance.unbalancedBy.toFixed(2)}`,
    });

    // 4. 凭证号连续性
    const numbers = all.map((v: any) => String(v.number || '')).sort();
    const dup = numbers.length - new Set(numbers).size;
    result.push({
      name: '凭证号无重复',
      ok: dup === 0,
      detail: dup === 0 ? `${numbers.length} 个凭证号唯一` : `${dup} 个重复号`,
    });

    return result;
  }, [data, opening, accounts, allData, enterprise]);

  const passed = checks.filter((c) => c.ok).length;

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>检测报告</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「结账 → 检测报告」：结账前先跑一遍体检，避免带病结账。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Tag color={passed === checks.length ? 'green' : 'orange'}>
            通过 {passed} / {checks.length}
          </Tag>
        </Space>
        <Table
          rowKey="name"
          pagination={false}
          data={checks}
          columns={[
            { title: '检测项', dataIndex: 'name' },
            { title: '结果', dataIndex: 'ok', width: 100, render: (v: boolean) => (v ? <Tag color="green">通过</Tag> : <Tag color="red">不通过</Tag>) },
            { title: '说明', dataIndex: 'detail' },
          ]}
        />
      </Card>
    </div>
  );
}
