import React, { useMemo, useState } from 'react';
import { Alert, Card, Select, Space, Table, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import PeriodPicker from '@/components/PeriodPicker';
import { useQueryPeriod } from '@/bookkeeping/period-scope';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 核算项目明细账：逆向自金蝶「账簿 → 核算项目明细账」
 * 该账套没有独立的辅助核算档案，业务上用「明细科目」承载核算项目，
 * 因此这里按明细科目展开逐笔明细，效果与金蝶的核算项目明细账一致。
 */
export default function AuxDetailPage() {
  const { data, accounts, period } = useEnterprise() as any;
  const periodKey = useQueryPeriod() || '2026-11';
  const [code, setCode] = useState('');

  const options = useMemo(
    () =>
      ((accounts || []) as any[])
        .filter((a) => String(a.code || '').length > 4)
        .sort((a, b) => String(a.code).localeCompare(String(b.code)))
        .map((a) => ({ label: `${a.code} ${a.name}`, value: String(a.code) })),
    [accounts]
  );

  const { rows, totals } = useMemo(() => {
    if (!code) return { rows: [], totals: { debit: 0, credit: 0 } };
    const vouchers = ((data as any)?.vouchers || []).filter((v: any) => String(v.date || '').startsWith(periodKey));
    const list: any[] = [];
    let balance = 0;
    vouchers.forEach((v: any) => {
      (v.entries || []).forEach((e: any) => {
        if (String(e.accountCode || '') !== code) return;
        const debit = Number(e.debit) || 0;
        const credit = Number(e.credit) || 0;
        balance += debit - credit;
        list.push({
          key: `${v.number}-${list.length}`,
          date: v.date,
          number: v.number,
          summary: e.summary || v.summary || '',
          debit,
          credit,
          balance,
        });
      });
    });
    return {
      rows: list,
      totals: {
        debit: list.reduce((s, r) => s + r.debit, 0),
        credit: list.reduce((s, r) => s + r.credit, 0),
      },
    };
  }, [code, data, periodKey]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>核算项目明细账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 核算项目明细账」。本账套以明细科目承载核算项目，选择后显示逐笔明细与余额。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <span>核算项目（明细科目）：</span>
          <Select
            showSearch
            style={{ width: 380 }}
            value={code || undefined}
            placeholder="输入编码或名称搜索"
            options={options}
            onChange={(v) => setCode(String(v))}
          />
          <PeriodPicker />
        </Space>

        {!code && <Alert type="info" content="请选择核算项目后查看明细。" />}

        {code && (
          <Table
            rowKey="key"
            size="small"
            pagination={{ pageSize: 30 }}
            border
            data={rows}
            columns={[
              { title: '日期', dataIndex: 'date', width: 110 },
              { title: '凭证号', dataIndex: 'number', width: 140 },
              { title: '摘要', dataIndex: 'summary' },
              { title: '借方', dataIndex: 'debit', width: 130, align: 'right', render: (v: number) => (v ? money(v) : '') },
              { title: '贷方', dataIndex: 'credit', width: 130, align: 'right', render: (v: number) => (v ? money(v) : '') },
              { title: '余额', dataIndex: 'balance', width: 140, align: 'right', render: (v: number) => money(v) },
            ]}
            summary={() => (
              <Table.Summary>
                <Table.Summary.Row>
                  <Table.Summary.Cell>合计</Table.Summary.Cell>
                  <Table.Summary.Cell />
                  <Table.Summary.Cell />
                  <Table.Summary.Cell>
                    <span style={{ float: 'right', fontWeight: 600 }}>{money(totals.debit)}</span>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell>
                    <span style={{ float: 'right', fontWeight: 600 }}>{money(totals.credit)}</span>
                  </Table.Summary.Cell>
                  <Table.Summary.Cell />
                </Table.Summary.Row>
              </Table.Summary>
            )}
            noDataElement={<div style={{ padding: 24, color: '#c9cdd4' }}>该核算项目本期没有发生额</div>}
          />
        )}
      </Card>
    </div>
  );
}
