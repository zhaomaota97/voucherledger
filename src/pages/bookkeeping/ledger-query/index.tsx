import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Input, Message, Pagination, Select, Space, Table, Tabs, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import PeriodPicker from '@/components/PeriodPicker';
import { useQueryPeriod } from '@/bookkeeping/period-scope';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 账簿查询：逆向自金蝶「账簿」菜单
 * 金蝶真实菜单：明细账 / 总账 / 凭证汇总表 / 科目余额表 / 数量金额明细账 / 数量金额总账 / 多栏账 / 核算项目余额表 / 核算项目明细账
 * 明细账结构：工具栏（期间 / 快捷查询 / 刷新 / ◀▶ / 打印·连续打印·导出）+ 右侧「快速切换」科目树 + 表格（凭证字号/摘要/借方/贷方/方向/余额）
 * 表格含 期初余额 / 明细行 / 本期合计 / 本年累计 四类行
 */
export default function LedgerQueryPage({ fixedTab }: { fixedTab?: string } = {}) {
  const { accounts, period } = useEnterprise() as any;
  const [tab, setTab] = useState(
    () => fixedTab || new URLSearchParams(window.location.search).get('tab') || 'detail'
  );
  const history = useHistory();
  const queryPeriod = useQueryPeriod() || '2026-11';
  const periodKey = queryPeriod.replace('-', '');
  const [level, setLevel] = useState(1);
  const [account, setAccount] = useState('1001');
  const [parent, setParent] = useState('5602');
  const [rows, setRows] = useState<any[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const pageRows = useMemo(
    () => rows.slice((page - 1) * pageSize, page * pageSize),
    [rows, page, pageSize]
  );
  const [columns, setColumns] = useState<any[]>([]);
  const [multiBegin, setMultiBegin] = useState(0);
  const [multiPeriodTotal, setMultiPeriodTotal] = useState<any>({});
  const [multiYearTotal, setMultiYearTotal] = useState<any>({});
  const [beginBalance, setBeginBalance] = useState(0);
  const [periodTotal, setPeriodTotal] = useState<any>({ debit: 0, credit: 0 });
  const [yearTotal, setYearTotal] = useState<any>({ debit: 0, credit: 0 });
  const [endBalance, setEndBalance] = useState(0);
  const [acctSearch, setAcctSearch] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    setError('');
    const api: any = enterpriseApi as any;
    let p: Promise<any>;
    if (tab === 'trial') p = api.reportTrial(periodKey, level);
    else if (tab === 'general') p = api.reportGeneral(periodKey);
    else if (tab === 'detail') p = api.reportDetail(periodKey, account);
    else p = api.reportMulticolumn(periodKey, parent);
    p.then((res: any) => {
      if (tab === 'detail') {
        setPage(1);
      setRows(res.rows || []);
        setBeginBalance(res.beginBalance || 0);
        setPeriodTotal(res.periodTotal || { debit: 0, credit: 0 });
        setYearTotal(res.yearTotal || { debit: 0, credit: 0 });
        setEndBalance(res.endBalance || 0);
      } else if (tab === 'multicolumn') {
        setPage(1);
      setRows(res.rows || []);
        setColumns(res.columns || []);
        setMultiBegin(res.beginBalance || 0);
        setMultiPeriodTotal(res.periodTotal || {});
        setMultiYearTotal(res.yearTotal || {});
      } else {
        setPage(1);
      setRows(res.rows || []);
      }
    })
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, [tab, account, periodKey]);

  const periodLabel = (
    <span style={{ fontSize: 12, color: 'var(--color-text-2)' }}>{period?.label || periodKey}</span>
  );

  const leafAccounts = useMemo(() => {
    const all = (accounts || []) as any[];
    const codes = all.map((a) => String(a.code));
    // 金蝶「快速切换」只列末级科目
    const leaves = all.filter((a) => !codes.some((c) => c !== String(a.code) && c.startsWith(String(a.code))));
    return leaves
      .filter((a) => !acctSearch || `${a.code} ${a.name}`.includes(acctSearch))
      .slice()
      .sort((a: any, b: any) => String(a.code).localeCompare(String(b.code)));
  }, [accounts, acctSearch]);

  const exportCsv = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据哦！');
      return;
    }
    const head = ['凭证字号', '摘要', '借方', '贷方', '方向', '余额'];
    const lines = [
      head.join(','),
      `期初余额,,,,,${beginBalance.toFixed(2)}`,
      ...rows.map((r) => [r.number, `"${(r.summary || '').replace(/"/g, '""')}"`, r.debit.toFixed(2), r.credit.toFixed(2), r.dcType, r.balance.toFixed(2)].join(',')),
      `本期合计,,${periodTotal.debit.toFixed(2)},${periodTotal.credit.toFixed(2)},,${endBalance.toFixed(2)}`,
      `本年累计,,${yearTotal.debit.toFixed(2)},${yearTotal.credit.toFixed(2)},,${endBalance.toFixed(2)}`,
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `明细账-${account}-${periodKey}.csv`;
    a.click();
  };

  const trialCols = [
    { title: '科目编码', dataIndex: 'number', width: 140, fixed: 'left' as const },
    { title: '科目名称', dataIndex: 'name', width: 200, fixed: 'left' as const },
    { title: '期初借方', dataIndex: 'beginDebit', align: 'right' as const, render: money },
    { title: '期初贷方', dataIndex: 'beginCredit', align: 'right' as const, render: money },
    { title: '本期借方', dataIndex: 'debit', align: 'right' as const, render: money },
    { title: '本期贷方', dataIndex: 'credit', align: 'right' as const, render: money },
    { title: '本年累计借方', dataIndex: 'ytdDebit', align: 'right' as const, render: money },
    { title: '本年累计贷方', dataIndex: 'ytdCredit', align: 'right' as const, render: money },
    { title: '期末借方', dataIndex: 'endDebit', align: 'right' as const, render: money },
    { title: '期末贷方', dataIndex: 'endCredit', align: 'right' as const, render: money },
  ];

  const generalCols = [
    { title: '科目编码', dataIndex: 'number', width: 140 },
    { title: '科目名称', dataIndex: 'name' },
    { title: '期初方向', dataIndex: 'beginDcType', width: 90 },
    { title: '期初余额', dataIndex: 'beginBalance', align: 'right' as const, render: money },
    { title: '本期借方', dataIndex: 'periodDebit', align: 'right' as const, render: money },
    { title: '本期贷方', dataIndex: 'periodCredit', align: 'right' as const, render: money },
    { title: '本年借方', dataIndex: 'ytdDebit', align: 'right' as const, render: money },
    { title: '本年贷方', dataIndex: 'ytdCredit', align: 'right' as const, render: money },
    { title: '方向', dataIndex: 'dcType', width: 80 },
    { title: '期末余额', dataIndex: 'endBalance', align: 'right' as const, render: money },
  ];

  const multiCols = useMemo(() => {
    if (tab !== 'multicolumn') return [];
    return [
      { title: '期间', dataIndex: 'period', width: 110, fixed: 'left' as const },
      ...columns.map((c: any) => ({
        title: `${c.code} ${c.name}`,
        dataIndex: c.code,
        align: 'right' as const,
        render: (v: number) => money(v),
      })),
      { title: '合计', dataIndex: 'total', align: 'right' as const, render: money },
    ];
  }, [tab, columns]);

  const exportMulti = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据哦！');
      return;
    }
    const head = ['日期', '凭证字号', '摘要', ...columns.map((c: any) => `${c.code} ${c.name}`), '合计'];
    const lines = [head.join(',')];
    lines.push(['', '', '期初余额', ...columns.map(() => ''), multiBegin.toFixed(2)].join(','));
    rows.forEach((r: any) => {
      lines.push([
        r.date,
        r.number,
        `"${(r.summary || '').replace(/"/g, '""')}"`,
        ...columns.map((c: any) => (r[c.code] === '' ? '' : Number(r[c.code]).toFixed(2))),
        (r.total || 0).toFixed(2),
      ].join(','));
    });
    lines.push(['', '', '本期合计', ...columns.map((c: any) => (multiPeriodTotal[c.code] || 0).toFixed(2)), (multiPeriodTotal.total || 0).toFixed(2)].join(','));
    lines.push(['', '', '本年累计', ...columns.map((c: any) => (multiYearTotal[c.code] || 0).toFixed(2)), (multiYearTotal.total || 0).toFixed(2)].join(','));
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `多栏账-${parent}-${periodKey}.csv`;
    a.click();
  };

  const exportTrial = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据哦！');
      return;
    }
    const head = ['科目编码', '科目名称', '期初借方', '期初贷方', '本期借方', '本期贷方', '本年累计借方', '本年累计贷方', '期末借方', '期末贷方'];
    const lines = [
      head.join(','),
      ...rows.map((r: any) =>
        [
          r.number,
          `"${r.name}"`,
          (r.beginDebit || 0).toFixed(2),
          (r.beginCredit || 0).toFixed(2),
          (r.debit || 0).toFixed(2),
          (r.credit || 0).toFixed(2),
          (r.ytdDebit || 0).toFixed(2),
          (r.ytdCredit || 0).toFixed(2),
          (r.endDebit || 0).toFixed(2),
          (r.endCredit || 0).toFixed(2),
        ].join(',')
      ),
    ];
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `科目余额表-${periodKey}.csv`;
    a.click();
  };

  const exportGeneral = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据哦！');
      return;
    }
    const head = ['科目编码', '科目名称', '期间', '摘要', '借方', '贷方', '方向', '余额'];
    const lines = [head.join(',')];
    rows.forEach((r: any) => {
      lines.push([r.number, r.name, periodKey, '期初余额', '', '', r.beginDcType, Math.abs(r.beginBalance || 0).toFixed(2)].join(','));
      lines.push([r.number, r.name, periodKey, '本期合计', (r.periodDebit || 0).toFixed(2), (r.periodCredit || 0).toFixed(2), r.dcType, Math.abs(r.endBalance || 0).toFixed(2)].join(','));
      lines.push([r.number, r.name, periodKey, '本年累计', (r.ytdDebit || 0).toFixed(2), (r.ytdCredit || 0).toFixed(2), r.dcType, Math.abs(r.endBalance || 0).toFixed(2)].join(','));
    });
    const blob = new Blob(['\ufeff' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `总账-${periodKey}.csv`;
    a.click();
  };

  const acc = (accounts || []).find((a: any) => a.code === account);
  const currentIndex = leafAccounts.findIndex((a: any) => a.code === account);

  return (
    <div style={{ padding: 12, background: 'var(--color-fill-2)', minHeight: 'calc(100vh - 60px)' }}>
      <style>{styles}</style>

      <Tabs activeTab={tab} onChange={setTab} type="rounded" style={{ marginBottom: 8 }}>
        <Tabs.TabPane key="detail" title="明细账" />
        <Tabs.TabPane key="general" title="总账" />
        <Tabs.TabPane key="trial" title="科目余额表" />
        <Tabs.TabPane key="multicolumn" title="多栏账" />
      </Tabs>

      {error && <Alert type="error" content={error} style={{ marginBottom: 8 }} />}

      {tab === 'multicolumn' ? (
        <div className="lq-wrap">
          <div className="lq-toolbar">
            <div className="left">
              <PeriodPicker />
              <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>上级科目</span>
              <Select
                size="small"
                showSearch
                value={parent}
                onChange={setParent}
                style={{ width: 240 }}
                options={(accounts || [])
                  .filter((a: any) => String(a.code).length === 4)
                  .map((a: any) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
              />
              <Button size="small" onClick={load} loading={loading}>刷新</Button>
            </div>
            <div className="right">
              <Button size="small" onClick={exportMulti}>导出</Button>
            </div>
          </div>
          <div style={{ overflowX: 'auto' }}>
            <table className="lq-table lq-multi">
              <thead>
                <tr>
                  <th style={{ width: 90 }}>日期</th>
                  <th style={{ width: 120 }}>凭证字号</th>
                  <th style={{ width: 180 }}>摘要</th>
                  {columns.map((c: any) => (
                    <th key={c.code} style={{ width: 100, whiteSpace: 'nowrap' }} title={`${c.code} ${c.name}`}>
                      {c.name}
                    </th>
                  ))}
                  <th style={{ width: 110 }}>合计</th>
                </tr>
              </thead>
              <tbody>
                <tr className="lq-open">
                  <td />
                  <td />
                  <td>期初余额</td>
                  {columns.map((c: any) => (
                    <td key={c.code} className="num" />
                  ))}
                  <td className="num">{money(multiBegin)}</td>
                </tr>
                {pageRows.map((r: any, i: number) => (
                  <tr key={`${r.number}-${i}`}>
                    <td className="center">{(r.date || '').slice(5)}</td>
                    <td className="center">
                      <a
                        style={{ color: '#165dff' }}
                        onClick={() => {
                          if (r.voucherId) history.push(`/bookkeeping/voucher-new?edit=${r.voucherId}`);
                        }}
                      >
                        {r.number}
                      </a>
                    </td>
                    <td>{r.summary}</td>
                    {columns.map((c: any) => (
                      <td key={c.code} className="num">
                        {r[c.code] === '' || r[c.code] === undefined ? '' : money(Number(r[c.code]))}
                      </td>
                    ))}
                    <td className="num">{money(r.total)}</td>
                  </tr>
                ))}
                <tr className="lq-total">
                  <td />
                  <td />
                  <td>本期合计</td>
                  {columns.map((c: any) => (
                    <td key={c.code} className="num">
                      {multiPeriodTotal[c.code] ? money(Number(multiPeriodTotal[c.code])) : ''}
                    </td>
                  ))}
                  <td className="num">{money(multiPeriodTotal.total || 0)}</td>
                </tr>
                <tr className="lq-total">
                  <td />
                  <td />
                  <td>本年累计</td>
                  {columns.map((c: any) => (
                    <td key={c.code} className="num">
                      {multiYearTotal[c.code] ? money(Number(multiYearTotal[c.code])) : ''}
                    </td>
                  ))}
                  <td className="num">{money(multiYearTotal.total || 0)}</td>
                </tr>
              </tbody>
            </table>
            <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 0' }}>
              <Pagination
                size="small"
                current={page}
                pageSize={pageSize}
                total={rows.length}
                showTotal
                sizeCanChange
                onChange={(p, size) => { setPage(size !== pageSize ? 1 : p); setPageSize(size); }}
              />
            </div>
          </div>
          <div className="lq-footer">
            <span>共 {rows.length} 条分录 · {columns.length} 个明细科目</span>
          </div>
        </div>
      ) : tab === 'trial' ? (
        <div className="lq-wrap">
          <div className="lq-toolbar">
            <div className="left">
              <PeriodPicker />
              <span style={{ fontSize: 12, color: 'var(--color-text-3)' }}>级次</span>
              <Select size="small" value={level} onChange={setLevel} options={[{ label: '一级', value: 1 }, { label: '明细', value: 2 }]} style={{ width: 90 }} />
              <Button size="small" onClick={load} loading={loading}>刷新</Button>
            </div>
            <div className="right">
              <Button type="primary" size="small" onClick={() => window.print()}>打印</Button>
              <Button size="small" onClick={exportTrial}>导出</Button>
            </div>
          </div>
          <table className="lq-table lq-trial">
            <thead>
              <tr>
                <th rowSpan={2} style={{ width: 105 }}>科目编码</th>
                <th rowSpan={2} style={{ width: 355 }}>科目名称</th>
                <th colSpan={2} style={{ width: 210 }}>期初余额</th>
                <th colSpan={2} style={{ width: 210 }}>本期发生额</th>
                <th colSpan={2} style={{ width: 210 }}>本年累计发生额</th>
                <th colSpan={2} style={{ width: 210 }}>期末余额</th>
              </tr>
              <tr>
                <th style={{ width: 105 }}>借方</th>
                <th style={{ width: 105 }}>贷方</th>
                <th style={{ width: 105 }}>借方</th>
                <th style={{ width: 105 }}>贷方</th>
                <th style={{ width: 105 }}>借方</th>
                <th style={{ width: 105 }}>贷方</th>
                <th style={{ width: 105 }}>借方</th>
                <th style={{ width: 105 }}>贷方</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r: any) => (
                <tr key={r.number}>
                  <td>{r.number}</td>
                  <td>{r.name}</td>
                  <td className="num">{r.beginDebit ? money(r.beginDebit) : ''}</td>
                  <td className="num">{r.beginCredit ? money(r.beginCredit) : ''}</td>
                  <td className="num">{r.debit ? money(r.debit) : ''}</td>
                  <td className="num">{r.credit ? money(r.credit) : ''}</td>
                  <td className="num">{r.ytdDebit ? money(r.ytdDebit) : ''}</td>
                  <td className="num">{r.ytdCredit ? money(r.ytdCredit) : ''}</td>
                  <td className="num">{r.endDebit ? money(r.endDebit) : ''}</td>
                  <td className="num">{r.endCredit ? money(r.endCredit) : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 0' }}>
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={rows.length}
              showTotal
              sizeCanChange
              onChange={(p, size) => { setPage(size !== pageSize ? 1 : p); setPageSize(size); }}
            />
          </div>
          <div className="lq-footer">
            <span>共 {rows.length} 个科目</span>
          </div>
        </div>
      ) : tab === 'general' ? (
        <div className="lq-wrap">
          <div className="lq-toolbar">
            <div className="left">
              <PeriodPicker />
              <Button size="small" onClick={load} loading={loading}>刷新</Button>
            </div>
            <div className="right">
              <Button type="primary" size="small" onClick={() => window.print()}>打印</Button>
              <Button size="small" onClick={exportGeneral}>导出</Button>
            </div>
          </div>
          <table className="lq-table lq-general">
            <thead>
              <tr>
                <th style={{ width: 105 }}>科目编码</th>
                <th style={{ width: 355 }}>科目名称</th>
                <th style={{ width: 105 }}>期间</th>
                <th style={{ width: 155 }}>摘要</th>
                <th style={{ width: 105 }}>借方</th>
                <th style={{ width: 105 }}>贷方</th>
                <th style={{ width: 65 }}>方向</th>
                <th style={{ width: 105 }}>余额</th>
              </tr>
            </thead>
            <tbody>
              {pageRows.map((r: any) => (
                <React.Fragment key={r.number}>
                  <tr>
                    <td rowSpan={3}>{r.number}</td>
                    <td rowSpan={3}>{r.name}</td>
                    <td rowSpan={3} className="center">{periodKey}</td>
                    <td>期初余额</td>
                    <td className="num" />
                    <td className="num" />
                    <td className="center">{r.beginDcType}</td>
                    <td className="num">{money(Math.abs(r.beginBalance || 0))}</td>
                  </tr>
                  <tr>
                    <td>本期合计</td>
                    <td className="num">{r.periodDebit ? money(r.periodDebit) : ''}</td>
                    <td className="num">{r.periodCredit ? money(r.periodCredit) : ''}</td>
                    <td className="center">{r.dcType}</td>
                    <td className="num">{money(Math.abs(r.endBalance || 0))}</td>
                  </tr>
                  <tr>
                    <td>本年累计</td>
                    <td className="num">{r.ytdDebit ? money(r.ytdDebit) : ''}</td>
                    <td className="num">{r.ytdCredit ? money(r.ytdCredit) : ''}</td>
                    <td className="center">{r.dcType}</td>
                    <td className="num">{money(Math.abs(r.endBalance || 0))}</td>
                  </tr>
                </React.Fragment>
              ))}
            </tbody>
          </table>
          <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 0' }}>
            <Pagination
              size="small"
              current={page}
              pageSize={pageSize}
              total={rows.length}
              showTotal
              sizeCanChange
              onChange={(p, size) => { setPage(size !== pageSize ? 1 : p); setPageSize(size); }}
            />
          </div>
          <div className="lq-footer">
            <span>共 {rows.length} 个科目 · {rows.length * 3} 行</span>
          </div>
        </div>
      ) : tab === 'detail' ? (
        <div className="lq-wrap">
          <div className="lq-toolbar">
            <div className="left">
              <PeriodPicker />
              <Button size="small" onClick={() => Message.info('快捷查询：按凭证字号/摘要/金额过滤，下一轮补齐')}>
                快捷查询
              </Button>
              <Button size="small" onClick={load} loading={loading}>
                刷新
              </Button>
              <Button
                size="small"
                disabled={currentIndex <= 0}
                onClick={() => currentIndex > 0 && setAccount(leafAccounts[currentIndex - 1].code)}
              >
                ◀
              </Button>
              <Button
                size="small"
                disabled={currentIndex < 0 || currentIndex >= leafAccounts.length - 1}
                onClick={() => currentIndex >= 0 && setAccount(leafAccounts[currentIndex + 1].code)}
              >
                ▶
              </Button>
            </div>
            <div className="right">
              <Button type="primary" size="small" onClick={() => window.print()}>
                打印
              </Button>
              <Button size="small" onClick={() => Message.info('连续打印：一次打印多科目明细账，下一轮补齐')}>
                连续打印
              </Button>
              <Button size="small" onClick={exportCsv}>
                导出 ▾
              </Button>
            </div>
          </div>

          <div className="lq-body">
            <div className="lq-main">
              <table className="lq-table">
                <thead>
                  <tr>
                    <th className="col-title">{acc ? `${acc.code} ${acc.name}` : account}</th>
                    <th style={{ width: 110 }}>凭证字号</th>
                    <th>摘要</th>
                    <th style={{ width: 120 }}>借方</th>
                    <th style={{ width: 120 }}>贷方</th>
                    <th style={{ width: 60 }}>方向</th>
                    <th style={{ width: 130 }}>余额</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="lq-open">
                    <td />
                    <td />
                    <td>期初余额</td>
                    <td />
                    <td />
                    <td>{beginBalance >= 0 ? '借' : '贷'}</td>
                    <td className="num">{money(Math.abs(beginBalance))}</td>
                  </tr>
                  {pageRows.map((r: any, i: number) => (
                    <tr key={`${r.number}-${i}`}>
                      <td />
                      <td className="center">
                        <a
                          style={{ color: '#165dff' }}
                          onClick={() => {
                            if (r.voucherId) history.push(`/bookkeeping/voucher-new?edit=${r.voucherId}`);
                          }}
                        >
                          {r.number}
                        </a>
                      </td>
                      <td>{r.summary}</td>
                      <td className="num">{r.debit ? money(r.debit) : ''}</td>
                      <td className="num">{r.credit ? money(r.credit) : ''}</td>
                      <td className="center">{r.dcType}</td>
                      <td className="num">{money(Math.abs(r.balance))}</td>
                    </tr>
                  ))}
                  <tr className="lq-total">
                    <td />
                    <td />
                    <td>本期合计</td>
                    <td className="num">{periodTotal.debit ? money(periodTotal.debit) : ''}</td>
                    <td className="num">{periodTotal.credit ? money(periodTotal.credit) : ''}</td>
                    <td className="center">{endBalance >= 0 ? '借' : '贷'}</td>
                    <td className="num">{money(Math.abs(endBalance))}</td>
                  </tr>
                  <tr className="lq-total">
                    <td />
                    <td />
                    <td>本年累计</td>
                    <td className="num">{yearTotal.debit ? money(yearTotal.debit) : ''}</td>
                    <td className="num">{yearTotal.credit ? money(yearTotal.credit) : ''}</td>
                    <td className="center">{endBalance >= 0 ? '借' : '贷'}</td>
                    <td className="num">{money(Math.abs(endBalance))}</td>
                  </tr>
                </tbody>
              </table>
              <div style={{ display: 'flex', justifyContent: 'flex-end', padding: '8px 0' }}>
                <Pagination
                  size="small"
                  current={page}
                  pageSize={pageSize}
                  total={rows.length}
                  showTotal
                  sizeCanChange
                  onChange={(p, size) => { setPage(size !== pageSize ? 1 : p); setPageSize(size); }}
                />
              </div>
              <div className="lq-footer">
                <span>共 {rows.length + 4} 条</span>
                <span className="pager">
                  ‹ ‹‹ 1 共 1 页 › ››
                  <Select size="mini" value={500} options={[{ label: '500', value: 500 }]} style={{ width: 70 }} />
                </span>
              </div>
            </div>

            <div className="lq-side">
              <div className="side-title">» 快速切换</div>
              <Input
                size="small"
                placeholder="搜索科目"
                value={acctSearch}
                onChange={setAcctSearch}
                allowClear
              />
              <div className="side-list">
                {leafAccounts.map((a: any) => (
                  <div
                    key={a.code}
                    className={`side-item${a.code === account ? ' active' : ''}`}
                    style={{ paddingLeft: 6 + Math.max(0, String(a.code).length - 4) * 6 }}
                    onClick={() => setAccount(a.code)}
                  >
                    {String(a.code).length === 4 ? '▸ ' : ''}
                    {a.code} {a.name}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <Card>
          <Space wrap style={{ marginBottom: 12 }}>
            <span>期间：</span>
            <PeriodPicker />
            {tab === 'trial' && (
              <>
                <span>级次：</span>
                <Select value={level} onChange={setLevel} style={{ width: 90 }}>
                  <Select.Option value={1}>一级</Select.Option>
                  <Select.Option value={2}>明细</Select.Option>
                </Select>
              </>
            )}
            {tab === 'multicolumn' && (
              <>
                <span>上级科目：</span>
                <Select
                  showSearch
                  style={{ width: 260 }}
                  value={parent}
                  onChange={setParent}
                  options={(accounts || [])
                    .filter((a: any) => a.code.length === 4)
                    .map((a: any) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
                />
              </>
            )}
            <Button type="primary" onClick={load} loading={loading}>
              查询
            </Button>
            <Tag color="arcoblue">{rows.length} 行</Tag>
          </Space>
          <Table
            rowKey={(r: any) => `${r.number || r.period}-${r.accountCode || ''}-${r.date || ''}`}
            loading={loading}
            pagination={{ pageSize: 50 }}
            data={rows}
            scroll={{ x: 'max-content' }}
            columns={(tab === 'trial' ? trialCols : generalCols.length ? (tab === 'general' ? generalCols : multiCols) : multiCols) as any}
          />
        </Card>
      )}
    </div>
  );
}

const styles = `
.lq-wrap { background: var(--color-bg-2); border: 1px solid var(--color-border-2); }
.lq-toolbar { display: flex; justify-content: space-between; align-items: center; padding: 8px 10px; border-bottom: 1px solid var(--color-border-2); gap: 8px; }
.lq-toolbar .left, .lq-toolbar .right { display: flex; align-items: center; gap: 8px; }
.lq-body { display: flex; min-height: 420px; }
.lq-main { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.lq-table { width: 100%; border-collapse: collapse; font-size: 13px; }
.lq-table th, .lq-table td { border: 1px solid var(--color-border-2); padding: 6px 8px; height: 34px; }
.lq-table thead th { background: var(--color-fill-1); font-weight: 600; color: var(--color-text-1); text-align: center; }
.lq-table td.num { text-align: right; font-variant-numeric: tabular-nums; }
.lq-table td.center { text-align: center; }
.lq-table .col-title { text-align: left; font-weight: 600; }
.lq-table tr.lq-total td { background: var(--color-fill-1); font-weight: 600; }
.lq-general tbody td { height: 30px; }
.lq-general tbody tr:nth-child(3n+2) td { border-top-color: var(--color-border-1); }
.lq-footer { display: flex; justify-content: space-between; align-items: center; padding: 6px 10px; color: var(--color-text-3); font-size: 12px; border-top: 1px solid var(--color-border-2); }
.lq-footer .pager { display: inline-flex; align-items: center; gap: 6px; }
.lq-side { width: 260px; border-left: 1px solid var(--color-border-2); padding: 8px; display: flex; flex-direction: column; gap: 6px; background: var(--color-bg-2); }
.lq-side .side-title { font-size: 13px; color: var(--color-text-1); font-weight: 600; }
.lq-side .side-list { flex: 1; overflow: auto; max-height: 520px; }
.lq-side .side-item { padding: 4px 6px; font-size: 12px; color: var(--color-text-2); cursor: pointer; border-radius: 3px; }
.lq-side .side-item:hover { background: var(--color-border-1); }
.lq-side .side-item.active { background: #e8f3ff; color: #165dff; font-weight: 600; }
@media print { .lq-toolbar, .lq-side, .lq-footer { display: none; } }
`;
