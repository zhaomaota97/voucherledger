import React, { useMemo, useState } from 'react';
import { Button, Message, Select } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 凭证汇总表：逆向自金蝶「账簿 → 凭证汇总表」
 * 列：科目编码205 / 科目名称405 / 借方金额155 / 贷方金额155
 * 行：按科目汇总当期借贷发生额（无发生额不列），末尾「合计」行
 */
export default function VoucherSummaryPage() {
  const { enterprise, data, allData, period } = useEnterprise() as any;
  const [periodKey, setPeriodKey] = useState((period?.key || '2026-11') as string);

  const monthOptions = useMemo(
    () =>
      Array.from({ length: 12 }).map((_, i) => {
        const m = String(i + 1).padStart(2, '0');
        return { label: `2026年第${i + 1}期`, value: `2026-${m}` };
      }),
    []
  );

  const accounts = ((useEnterprise() as any).accounts || []) as any[];
  const accountName = useMemo(() => {
    const map: Record<string, string> = {};
    accounts.forEach((a: any) => {
      if (a && a.code) map[String(a.code)] = a.name || '';
    });
    return map;
  }, [accounts]);

  const periodVouchers = useMemo(() => {
    const vouchers = ((allData?.[enterprise?.id]?.vouchers || []) as any[]);
    return vouchers.filter((v) => String(v.date || '').startsWith(periodKey));
  }, [allData, enterprise, periodKey]);

  const rows = useMemo(() => {
    // 金蝶「凭证汇总表」按一级科目（前 4 位）汇总
    const bucket = new Map<string, { code: string; name: string; debit: number; credit: number }>();
    periodVouchers.forEach((v) => {
      (v.entries || []).forEach((e: any) => {
        const full = String(e.accountCode || '');
        if (!full) return;
        const code = /^\d{4,}$/.test(full) ? full.slice(0, 4) : full;
        const cur = bucket.get(code) || {
          code,
          name: accountName[code] || e.accountName || '',
          debit: 0,
          credit: 0,
        };
        cur.debit += Number(e.debit) || 0;
        cur.credit += Number(e.credit) || 0;
        bucket.set(code, cur);
      });
    });
    return Array.from(bucket.values())
      .filter((r) => r.debit || r.credit)
      .sort((a, b) => a.code.localeCompare(b.code));
  }, [periodVouchers, accountName]);

  const attachTotal = periodVouchers.reduce((sum, v) => sum + (Number(v.attachCount) || 0), 0);

  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);

  const exportCsv = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据哦！');
      return;
    }
    const lines = [
      ['科目编码', '科目名称', '借方金额', '贷方金额'].join(','),
      ...rows.map((r) => [r.code, `"${r.name}"`, r.debit.toFixed(2), r.credit.toFixed(2)].join(',')),
      ['', '合计', totalDebit.toFixed(2), totalCredit.toFixed(2)].join(','),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `凭证汇总表-${periodKey}.csv`;
    a.click();
  };

  return (
    <div style={{ padding: 12, background: '#f7f8fa', minHeight: 'calc(100vh - 60px)' }}>
      <style>{`
        .vs-wrap { background: #fff; border: 1px solid #e5e6eb; }
        .vs-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px solid #e5e6eb; }
        .vs-toolbar .left, .vs-toolbar .right { display: flex; align-items: center; gap: 8px; }
        .vs-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .vs-table th, .vs-table td { border: 1px solid #e5e6eb; padding: 6px 8px; height: 34px; }
        .vs-table thead th { background: #fafafa; font-weight: 600; text-align: center; }
        .vs-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
        .vs-table tr.total td { background: #fafafa; font-weight: 600; }
        .vs-footer { padding: 6px 10px; color: #86909c; font-size: 12px; border-top: 1px solid #e5e6eb; }
        @media print { .vs-toolbar, .vs-footer { display: none; } }
      `}</style>

      <div className="vs-wrap">
        <div className="vs-toolbar">
          <div className="left">
            <Select size="small" value={periodKey} onChange={(v) => setPeriodKey(String(v))} options={monthOptions} style={{ width: 130 }} />
            <span style={{ fontSize: 12, color: '#4e5969' }}>
              {`${periodKey}-01 至 ${periodKey}-${new Date(Number(periodKey.slice(0, 4)), Number(periodKey.slice(5, 7)), 0).getDate()}`}
            </span>
            <span style={{ fontSize: 12, color: '#86909c' }}>
              「凭证总张数：{periodVouchers.length} 张，附件总张数：{attachTotal} 张」
            </span>
          </div>
          <div className="right">
            <Button type="primary" size="small" onClick={() => window.print()}>
              打印
            </Button>
            <Button size="small" onClick={exportCsv}>
              导出
            </Button>
          </div>
        </div>

        <table className="vs-table">
          <colgroup>
            <col style={{ width: 205 }} />
            <col style={{ width: 405 }} />
            <col style={{ width: 155 }} />
            <col style={{ width: 155 }} />
          </colgroup>
          <thead>
            <tr>
              <th>科目编码</th>
              <th>科目名称</th>
              <th>借方金额</th>
              <th>贷方金额</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code}>
                <td>{r.code}</td>
                <td>{r.name}</td>
                <td className="num">{r.debit ? money(r.debit) : ''}</td>
                <td className="num">{r.credit ? money(r.credit) : ''}</td>
              </tr>
            ))}
            <tr className="total">
              <td />
              <td>合计</td>
              <td className="num">{money(totalDebit)}</td>
              <td className="num">{money(totalCredit)}</td>
            </tr>
          </tbody>
        </table>

        <div className="vs-footer">
          借方合计 {money(totalDebit)} ／ 贷方合计 {money(totalCredit)}
        </div>
      </div>
    </div>
  );
}
