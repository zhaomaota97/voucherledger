import React, { useMemo, useState } from 'react';
import { Alert, Card, Select, Space, Table, Tabs, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 对应账簿「账簿 → 数量金额明细账 / 数量金额总账」 */
export default function QtyAmountPage() {
  const { data, accounts } = useEnterprise();
  const [accountCode, setAccountCode] = useState('');

  const hasQty = useMemo(
    () => ((data as any).vouchers || []).some((v: any) => (v.entries || []).some((e: any) => Number(e.qty) > 0)),
    [data]
  );

  const detailRows = useMemo(() => {
    if (!accountCode) return [];
    const rows: any[] = [];
    ((data as any).vouchers || []).forEach((v: any) => {
      (v.entries || []).forEach((e: any) => {
        if (String(e.accountCode || '') !== accountCode) return;
        rows.push({
          key: `${v.id}-${e.id || e.accountCode}-${rows.length}`,
          date: v.date,
          number: v.number,
          summary: e.summary || v.summary,
          qty: Number(e.qty) || 0,
          price: Number(e.price) || 0,
          debit: Number(e.debit) || 0,
          credit: Number(e.credit) || 0,
        });
      });
    });
    return rows;
  }, [data, accountCode]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>数量金额账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 数量金额明细账 / 数量金额总账」。凭证分录带数量与单价时生效。
      </Typography.Text>

      {!hasQty && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          content="当前账套的凭证没有录入数量/单价（从账无忧导入的凭证只有金额），因此这里为空；录入带数量的凭证后会自动出现。"
        />
      )}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <span>科目：</span>
          <Select
            showSearch
            style={{ width: 320 }}
            value={accountCode || undefined}
            placeholder="选择科目"
            onChange={setAccountCode}
            options={(accounts || []).map((a) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
            filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
          />
        </Space>
        <Tabs defaultActiveTab="detail">
          <Tabs.TabPane key="detail" title="数量金额明细账">
            <Table
              rowKey="key"
              pagination={{ pageSize: 20 }}
              data={detailRows}
              columns={[
                { title: '日期', dataIndex: 'date', width: 110 },
                { title: '凭证号', dataIndex: 'number', width: 150 },
                { title: '摘要', dataIndex: 'summary' },
                { title: '数量', dataIndex: 'qty', align: 'right', width: 100 },
                { title: '单价', dataIndex: 'price', align: 'right', width: 110, render: (v: number) => money(v) },
                { title: '借方', dataIndex: 'debit', align: 'right', width: 130, render: (v: number) => money(v) },
                { title: '贷方', dataIndex: 'credit', align: 'right', width: 130, render: (v: number) => money(v) },
              ]}
            />
          </Tabs.TabPane>
          <Tabs.TabPane key="general" title="数量金额总账">
            <Table
              rowKey="code"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={accountCode ? [{ code: accountCode, qty: detailRows.reduce((s, r) => s + r.qty, 0), debit: detailRows.reduce((s, r) => s + r.debit, 0), credit: detailRows.reduce((s, r) => s + r.credit, 0) }] : []}
              columns={[
                { title: '科目', dataIndex: 'code' },
                { title: '数量合计', dataIndex: 'qty', align: 'right' },
                { title: '借方合计', dataIndex: 'debit', align: 'right', render: (v: number) => money(v) },
                { title: '贷方合计', dataIndex: 'credit', align: 'right', render: (v: number) => money(v) },
              ]}
            />
          </Tabs.TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
