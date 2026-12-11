import React, { useMemo, useState } from 'react';
import { Card, Select, Space, Table, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 账无忧「账簿 → 多栏账」：选一个上级科目，把它的一级明细科目横向铺成列 */
export default function MultiColumnPage() {
  const { enterprise, allData, accounts } = useEnterprise();
  const [parentCode, setParentCode] = useState('');

  const parents = useMemo(
    () => (accounts || []).filter((a) => String(a.code || '').length === 4),
    [accounts]
  );

  const children = useMemo(
    () => (accounts || []).filter((a) => parentCode && String(a.code || '').startsWith(parentCode) && a.code !== parentCode),
    [accounts, parentCode]
  );

  const columnsDef = children.length ? children : [{ code: parentCode, name: '本科目' } as any];

  const rows = useMemo(() => {
    if (!parentCode) return [];
    const all = (allData?.[enterprise?.id]?.vouchers as any[]) || [];
    const keyOf = (code: string) => String(code || '').slice(0, 4) === parentCode.slice(0, 4) ? code : null;
    const byMonth = new Map<string, Record<string, number>>();
    all.forEach((v) => {
      const p = String(v.date || '').slice(0, 7);
      if (!p) return;
      (v.entries || []).forEach((e: any) => {
        const code = String(e.accountCode || '');
        if (!code.startsWith(parentCode)) return;
        const rec = byMonth.get(p) || {};
        const target = columnsDef.find((c: any) => c.code === code)?.code || code;
        rec[target] = (rec[target] || 0) + (Number(e.debit) || 0) - (Number(e.credit) || 0);
        byMonth.set(p, rec);
      });
    });
    return Array.from(byMonth.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, rec]) => {
        const total = Object.values(rec).reduce((s, x) => s + x, 0);
        return { period, ...rec, total: Math.round(total * 100) / 100 };
      });
  }, [parentCode, allData, enterprise, columnsDef]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>多栏账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 多栏账」：选一个上级科目，把下级明细科目做成横向栏目，按月看发生额。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <span>上级科目：</span>
          <Select
            showSearch
            style={{ width: 320 }}
            value={parentCode || undefined}
            placeholder="选择一级科目，如 管理费用"
            onChange={setParentCode}
            options={parents.map((a) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
            filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
          />
        </Space>
        <Table
          rowKey="period"
          pagination={false}
          data={rows}
          scroll={{ x: 'max-content' }}
          columns={[
            { title: '期间', dataIndex: 'period', fixed: 'left', width: 110 },
            ...columnsDef.map((c: any) => ({
              title: `${c.code} ${c.name}`,
              dataIndex: c.code,
              align: 'right' as const,
              render: (v: number) => money(v),
            })),
            { title: '合计', dataIndex: 'total', align: 'right' as const, render: (v: number) => money(v) },
          ]}
        />
      </Card>
    </div>
  );
}
