import React, { useMemo } from 'react';
import { Alert, Card, Table, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import PeriodPicker from '@/components/PeriodPicker';
import { useQueryPeriod } from '@/bookkeeping/period-scope';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 数量金额总账：逆向自金蝶「账簿 → 数量金额总账」
 * 只有分录带数量/单价时才产生数据；金蝶该账套同样为空。
 */
export default function QtyGeneralLedgerPage() {
  const { data, accounts, period } = useEnterprise() as any;
  const periodKey = useQueryPeriod() || '2026-11';

  const hasQty = useMemo(
    () => ((data as any)?.vouchers || []).some((v: any) => (v.entries || []).some((e: any) => Number(e.qty) > 0)),
    [data]
  );

  const rows = useMemo(() => {
    const vouchers = ((data as any)?.vouchers || []).filter((v: any) => String(v.date || '').startsWith(periodKey));
    const bucket: Record<string, any> = {};
    vouchers.forEach((v: any) => {
      (v.entries || []).forEach((e: any) => {
        const qtyIn = Number(e.qty) || 0;
        const debit = Number(e.debit) || 0;
        const credit = Number(e.credit) || 0;
        if (!qtyIn && !debit && !credit) return;
        const code = String(e.accountCode || '');
        if (!bucket[code]) {
          bucket[code] = {
            key: code,
            code,
            name: String((accounts || []).find((a: any) => String(a.code) === code)?.name || e.accountName || ''),
            qtyBegin: 0,
            amtBegin: 0,
            qtyIn: 0,
            amtIn: 0,
            qtyOut: 0,
            amtOut: 0,
          };
        }
        if (Number(e.qty) > 0) {
          if (debit) {
            bucket[code].qtyIn += qtyIn;
            bucket[code].amtIn += debit;
          } else if (credit) {
            bucket[code].qtyOut += qtyIn;
            bucket[code].amtOut += credit;
          }
        }
      });
    });
    return Object.values(bucket).filter((r: any) => r.qtyIn || r.qtyOut || r.amtIn || r.amtOut);
  }, [accounts, data, periodKey]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>数量金额总账</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「账簿 → 数量金额总账」。按科目汇总期初、本期收发与期末的数量和金额。
      </Typography.Text>
      <div style={{ marginTop: 12 }}>
        <PeriodPicker />
      </div>

      {!hasQty && (
        <Alert
          style={{ marginTop: 12 }}
          type="info"
          content="当前账套的凭证没有录入数量（从账无忧导入的凭证只有金额），因此这里为空；录入带数量的凭证后会自动出现。"
        />
      )}

      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="key"
          size="small"
          pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
          border
          data={rows}
          columns={[
            { title: '科目编码', dataIndex: 'code', width: 120 },
            { title: '科目名称', dataIndex: 'name', width: 220 },
            { title: '期初数量', dataIndex: 'qtyBegin', width: 110, align: 'right' },
            { title: '期初金额', dataIndex: 'amtBegin', width: 130, align: 'right', render: (v: number) => money(v) },
            { title: '本期收入数量', dataIndex: 'qtyIn', width: 120, align: 'right' },
            { title: '本期收入金额', dataIndex: 'amtIn', width: 130, align: 'right', render: (v: number) => money(v) },
            { title: '本期发出数量', dataIndex: 'qtyOut', width: 120, align: 'right' },
            { title: '本期发出金额', dataIndex: 'amtOut', width: 130, align: 'right', render: (v: number) => money(v) },
            {
              title: '期末数量',
              dataIndex: 'qtyEnd',
              width: 110,
              align: 'right',
              render: (_: any, r: any) => r.qtyBegin + r.qtyIn - r.qtyOut,
            },
            {
              title: '期末金额',
              dataIndex: 'amtEnd',
              width: 130,
              align: 'right',
              render: (_: any, r: any) => money(r.amtBegin + r.amtIn - r.amtOut),
            },
          ]}
          noDataElement={<div style={{ padding: 24, color: '#c9cdd4' }}>暂无数据</div>}
        />
      </Card>
    </div>
  );
}
