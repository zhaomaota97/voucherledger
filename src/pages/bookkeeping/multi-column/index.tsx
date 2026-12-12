import React, { useMemo, useState } from 'react';
import { Button, Card, Select, Space, Table, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import PeriodPicker from '@/components/PeriodPicker';
import { useQueryPeriod } from '@/bookkeeping/period-scope';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 多栏账：逆向自金蝶「账簿 → 多栏账」
 * 以某个费用/成本类科目为母科目，把其明细科目横向展开成多栏，逐凭证列出发生额。
 */
export default function MultiColumnPage() {
  const { data, accounts, period } = useEnterprise() as any;
  const [parent, setParent] = useState('5602');

  const periodKey = useQueryPeriod() || '2026-11';

  const parentOptions = useMemo(() => {
    const list = (accounts || []) as any[];
    const parents = list.filter((a) => /^\d{4}$/.test(String(a.code || '')) && /^[56]/.test(String(a.code || '')));
    return (parents.length ? parents : list.filter((a) => /^\d{4}$/.test(String(a.code || '')))).map((a: any) => ({
      label: `${a.code} ${a.name}`,
      value: String(a.code),
    }));
  }, [accounts]);

  const children = useMemo(() => {
    const list = (accounts || []) as any[];
    return list
      .filter((a) => String(a.code || '').startsWith(parent) && String(a.code || '').length > parent.length)
      .sort((a, b) => String(a.code).localeCompare(String(b.code)));
  }, [accounts, parent]);

  const { rows, columns, totals } = useMemo(() => {
    const vouchers = ((data as any)?.vouchers || []).filter((v: any) => String(v.date || '').startsWith(periodKey));
    const hit: Record<string, Record<string, number>> = {};
    const used = new Set<string>();

    vouchers.forEach((v: any) => {
      (v.entries || []).forEach((e: any) => {
        const code = String(e.accountCode || '');
        if (!code.startsWith(parent)) return;
        const key = String(v.number);
        hit[key] = hit[key] || {};
        hit[key][code] = (hit[key][code] || 0) + (Number(e.debit) || 0);
        used.add(code);
      });
    });

    const childCodes = children.filter((c: any) => used.has(String(c.code))).map((c: any) => String(c.code));
    const cols = (childCodes.length ? childCodes : children.map((c: any) => String(c.code))).slice(0, 8);

    const nameOf = (code: string) => String((accounts || []).find((a: any) => String(a.code) === code)?.name || code);

    const list = (Object.keys(hit).map((number, index) => {
      const voucher = vouchers.find((v: any) => String(v.number) === number);
      const cells: Record<string, number> = {};
      cols.forEach((code) => {
        cells[code] = hit[number][code] || 0;
      });
      const total = Object.values(cells).reduce((s, v) => s + v, 0);
      if (!total) return null;
      return {
        key: `${number}-${index}`,
        date: voucher?.date || '',
        number,
        summary: voucher?.summary || '',
        cells,
        total,
      };
    }).filter(Boolean)) as any[];

    const sum: Record<string, number> = {};
    cols.forEach((code) => {
      sum[code] = list.reduce((s, r) => s + (r.cells[code] || 0), 0);
    });

    const colsDef = [
      { title: '日期', dataIndex: 'date', width: 110 },
      { title: '凭证号', dataIndex: 'number', width: 130 },
      { title: '摘要', dataIndex: 'summary' },
      ...cols.map((code) => ({
        title: nameOf(code).replace(/^.*_/, ''),
        dataIndex: ['cells', code] as any,
        width: 120,
        align: 'right' as const,
        render: (v: number) => (v ? money(v) : ''),
      })),
      {
        title: '合计',
        dataIndex: 'total',
        width: 130,
        align: 'right' as const,
        render: (v: number) => money(v),
      },
    ];

    return { rows: list, columns: colsDef, totals: sum };
  }, [accounts, children, data, parent, periodKey]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>多栏账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 多栏账」。选择母科目后，按明细科目横向展开本期发生额。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <span>母科目：</span>
          <Select
            showSearch
            style={{ width: 320 }}
            value={parent}
            options={parentOptions}
            onChange={(v) => setParent(String(v))}
          />
          <PeriodPicker />
          <Button size="small" onClick={() => window.print()}>
            打印
          </Button>
        </Space>
        <Table
          rowKey="key"
          size="small"
          pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
          data={rows}
          columns={columns as any}
          border
          scroll={{ x: 'max-content' }}
          summary={() => (
            <Table.Summary>
              <Table.Summary.Row>
                <Table.Summary.Cell>合计</Table.Summary.Cell>
                <Table.Summary.Cell />
                <Table.Summary.Cell />
                {(columns.slice(3, -1) as any[]).map((c: any, i: number) => {
                  const code = String(c.dataIndex?.[1] || '');
                  return (
                    <Table.Summary.Cell key={i} >
                      <span style={{ float: 'right' }}>{money(totals[code] || 0)}</span>
                    </Table.Summary.Cell>
                  );
                })}
                <Table.Summary.Cell>
                  <span style={{ float: 'right', fontWeight: 600 }}>
                    {money(Object.values(totals).reduce((s, v) => s + v, 0))}
                  </span>
                </Table.Summary.Cell>
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
      </Card>
    </div>
  );
}
