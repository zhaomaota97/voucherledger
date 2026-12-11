import React, { useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  DatePicker,
  Dropdown,
  Input,
  Menu,
  Message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { formatMoney, removeVoucher, voucherStatusText } from '@/bookkeeping/utils';
import { buildVoucherEntriesCsv, downloadCsv } from '@/bookkeeping/export';
import { enterpriseApi } from '@/utils/apiClient';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 查凭证：照金蝶「查凭证」复刻
 * 工具栏：期间 | 快捷查询 | 刷新            新增 复制 打印 导出 审核 更多 回收站
 * 表头：□ 日期↑ | 凭证字号 | 附单据 | 摘要 | 科目 | 借方金额 | 贷方金额 | 制单人 | 审核人 | 操作
 * 每条分录一行，日期/凭证字号/附单据/制单人/审核人/操作按凭证合并单元格；操作 = 修改/删除/插入
 */
export default function VoucherListPage() {
  const { data, period, updateData, log } = useEnterprise() as any;
  const history = useHistory();
  const [keyword, setKeyword] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [range, setRange] = useState<any>(undefined);
  const [selected, setSelected] = useState<string[]>([]);
  const [viewing, setViewing] = useState<any>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);

  const periodKey = period?.key || '';

  const rangeBounds = useMemo(() => {
    if (!range || range.length !== 2 || !range[0]) return null;
    const from = new Date(range[0]);
    const to = new Date(range[1] || range[0]);
    return { from: from.toISOString().slice(0, 10), to: to.toISOString().slice(0, 10) };
  }, [range]);

  const vouchers = useMemo(() => {
    return (data?.vouchers || [])
      .filter((v: any) => {
        const day = String(v.date || '');
        if (rangeBounds) {
          if (day < rangeBounds.from || day > rangeBounds.to) return false;
        } else if (!day.startsWith(periodKey)) return false;
        if (keyword) {
          const text = [v.number, v.summary, ...(v.entries || []).map((e: any) => `${e.accountCode} ${e.accountName} ${e.summary}`)]
            .join(' ');
          if (!text.includes(keyword)) return false;
        }
        if (accountFilter && !(v.entries || []).some((e: any) => String(e.accountCode).startsWith(accountFilter))) return false;
        return true;
      })
      .slice()
      .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)));
  }, [data, periodKey, rangeBounds, keyword, accountFilter]);

  const paged = useMemo(() => {
    const start = (page - 1) * pageSize;
    return vouchers.slice(start, start + pageSize);
  }, [vouchers, page, pageSize]);

  const totalPages = Math.max(1, Math.ceil(vouchers.length / pageSize));
  const entryCount = vouchers.reduce((s: number, v: any) => s + Math.max(1, (v.entries || []).length), 0);
  const totalDebit = vouchers.reduce(
    (s: number, v: any) => s + (v.entries || []).reduce((x: number, e: any) => x + (Number(e.debit) || 0), 0),
    0
  );
  const totalCredit = vouchers.reduce(
    (s: number, v: any) => s + (v.entries || []).reduce((x: number, e: any) => x + (Number(e.credit) || 0), 0),
    0
  );

  const selectedVouchers = () => (data?.vouchers || []).filter((v: any) => selected.includes(String(v.id)));
  const allChecked = paged.length > 0 && paged.every((v: any) => selected.includes(String(v.id)));

  const toggleAll = () => {
    if (allChecked) {
      setSelected((cur) => cur.filter((id) => !paged.some((v: any) => String(v.id) === id)));
    } else {
      setSelected((cur) => Array.from(new Set([...cur, ...paged.map((v: any) => String(v.id))])));
    }
  };

  const setStatus = (from: string, to: string, label: string) => {
    const ids = new Set(selected);
    if (!ids.size) {
      Message.info('请先勾选凭证');
      return;
    }
    const targets = (data?.vouchers || []).filter((v: any) => ids.has(v.id) && v.status === from);
    if (!targets.length) {
      Message.warning(`所选凭证里没有「${(voucherStatusText as any)[from]}」的`);
      return;
    }
    updateData((current: any) => ({
      ...current,
      vouchers: current.vouchers.map((v: any) => (ids.has(v.id) && v.status === from ? { ...v, status: to } : v)),
    }));
    log?.(label, `${targets.length} 张`);
    Message.success(`${label} ${targets.length} 张`);
    setSelected([]);
  };

  const copySelected = () => {
    const picked = selectedVouchers();
    if (!picked.length) {
      Message.info('请先勾选凭证');
      return;
    }
    const copies = picked.map((v: any) => ({
      ...v,
      id: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      number: `${v.number}-复制`,
      status: 'draft',
      entries: (v.entries || []).map((e: any, i: number) => ({ ...e, id: `${v.id}-c${i}` })),
    }));
    updateData((current: any) => ({ ...current, vouchers: [...copies, ...current.vouchers] }));
    Message.success(`已复制 ${copies.length} 张`);
    setSelected([]);
  };

  const buildNumber = async (word = '记', month = periodKey) => {
    const tag = month.replace('-', '');
    try {
      const res: any = await enterpriseApi.nextVoucherNumber(month, word);
      return `${word}-${tag}-${String(res.next).padStart(3, '0')}`;
    } catch {
      return `${word}-${tag}-${String((data?.vouchers || []).length + 1).padStart(3, '0')}`;
    }
  };

  const insertVoucher = async (v: any) => {
    const word = String(v.number || '记').split('-')[0];
    const month = String(v.date).slice(0, 7);
    const number = await buildNumber(word, month);
    updateData((current: any) => ({
      ...current,
      vouchers: [
        { id: `v-${Date.now()}`, number, date: v.date, summary: '插入的凭证', status: 'draft', source: 'manual', entries: [] },
        ...current.vouchers,
      ],
    }));
    log?.('插入凭证', number);
    Message.success(`已插入 ${number}，点「修改」补录分录`);
  };

  const writeOff = async (v: any) => {
    const month = String(v.date).slice(0, 7);
    const number = await buildNumber(String(v.number || '记').split('-')[0], month);
    const entries = (v.entries || []).map((e: any, i: number) => ({
      ...e,
      id: `${number}-w${i}`,
      debit: Number(e.credit) || 0,
      credit: Number(e.debit) || 0,
      summary: `冲销 ${v.number}`.slice(0, 60),
    }));
    updateData((current: any) => ({
      ...current,
      vouchers: [
        { id: `v-${Date.now()}`, number, date: v.date, summary: `冲销 ${v.number}`, status: 'draft', source: 'manual', entries },
        ...current.vouchers,
      ],
    }));
    Message.success(`已生成冲销凭证 ${number}`);
  };

  const mergeSelected = async () => {
    const picked = selectedVouchers();
    if (picked.length < 2) {
      Message.info('至少选两张凭证');
      return;
    }
    if (new Set(picked.map((v: any) => v.date)).size > 1) {
      Message.error('只能合并日期相同的凭证');
      return;
    }
    const number = await buildNumber(String(picked[0].number || '记').split('-')[0], String(picked[0].date).slice(0, 7));
    const entries = picked.flatMap((v: any, vi: number) =>
      (v.entries || []).map((e: any, i: number) => ({ ...e, id: `${number}-m${vi}${i}` }))
    );
    updateData((current: any) => ({
      ...current,
      vouchers: [
        {
          id: `v-${Date.now()}`,
          number,
          date: picked[0].date,
          summary: `合并 ${picked.map((v: any) => v.number).join('、')}`.slice(0, 80),
          status: 'draft',
          source: 'manual',
          entries,
        },
        ...current.vouchers.filter((v: any) => !selected.includes(String(v.id))),
      ],
    }));
    Message.success(`已合并为 ${number}`);
    setSelected([]);
  };

  const remove = (v: any) => {
    updateData((current: any) => {
      const result = removeVoucher(current.vouchers, current.invoices, v.id);
      return { ...current, vouchers: result.vouchers, invoices: result.invoices };
    });
    log?.('删除凭证', v.number);
    Message.success('已删除，可在回收站恢复');
  };

  return (
    <div style={{ padding: 0, background: '#f7f8fa', minHeight: 'calc(100vh - 60px)' }}>
      <style>{styles}</style>

      {/* 顶部工具栏 */}
      <div className="vch-toolbar">
        <div className="left">
          <span className="page-title">查凭证</span>
          <DatePicker.RangePicker value={range} onChange={setRange} size="small" style={{ width: 220 }} />
          <Input
            size="small"
            placeholder="快捷查询：摘要 / 凭证号 / 科目"
            value={keyword}
            onChange={setKeyword}
            style={{ width: 220 }}
            allowClear
          />
          <Button
            size="small"
            onClick={() => {
              setKeyword('');
              setAccountFilter('');
              setRange(undefined);
              setPage(1);
            }}
          >
            刷新
          </Button>
        </div>
        <div className="right">
          <Button type="primary" size="small" onClick={() => history.push('/bookkeeping/voucher-new')}>
            新增
          </Button>
          <Button size="small" onClick={copySelected}>
            复制
          </Button>
          <Button size="small" onClick={() => window.print()}>
            打印
          </Button>
          <Button
            size="small"
            onClick={() => {
              const { headers, rows } = buildVoucherEntriesCsv(vouchers as any);
              downloadCsv(`凭证-${periodKey}.csv`, headers, rows);
            }}
          >
            导出
          </Button>
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'audit') setStatus('draft', 'audited', '审核');
                  if (key === 'unaudit') setStatus('audited', 'draft', '反审核');
                  if (key === 'post') setStatus('audited', 'posted', '记账');
                  if (key === 'unpost') setStatus('posted', 'audited', '取消记账');
                }}
              >
                <Menu.Item key="audit">审核</Menu.Item>
                <Menu.Item key="unaudit">反审核</Menu.Item>
                <Menu.Item key="post">记账</Menu.Item>
                <Menu.Item key="unpost">取消记账</Menu.Item>
              </Menu>
            }
          >
            <Button size="small">审核 ▾</Button>
          </Dropdown>
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'merge') mergeSelected();
                  if (key === 'writeoff') {
                    const picked = selectedVouchers();
                    if (!picked.length) Message.info('请先勾选凭证');
                    else picked.forEach((v: any) => writeOff(v));
                  }
                  if (key === 'delete') {
                    const picked = selectedVouchers();
                    if (!picked.length) Message.info('请先勾选凭证');
                    else
                      Modal.confirm({
                        title: `删除选中的 ${picked.length} 张凭证？`,
                        content: '删除后进入回收站，可恢复。',
                        okButtonProps: { status: 'danger' },
                        onOk: () => picked.forEach((v: any) => remove(v)),
                      });
                  }
                }}
              >
                <Menu.Item key="merge">合并凭证</Menu.Item>
                <Menu.Item key="writeoff">冲销凭证</Menu.Item>
                <Menu.Item key="delete">删除凭证</Menu.Item>
              </Menu>
            }
          >
            <Button size="small">更多 ▾</Button>
          </Dropdown>
          <Button size="small" onClick={() => history.push('/bookkeeping/recycle')}>
            回收站
          </Button>
        </div>
      </div>

      {/* 凭证表 */}
      <div className="vch-table-wrap">
        <table className="vch-table">
          <colgroup>
            <col style={{ width: 40 }} />
            <col style={{ width: 110 }} />
            <col style={{ width: 120 }} />
            <col style={{ width: 80 }} />
            <col />
            <col style={{ width: 300 }} />
            <col style={{ width: 130 }} />
            <col style={{ width: 130 }} />
            <col style={{ width: 90 }} />
            <col style={{ width: 90 }} />
            <col style={{ width: 70 }} />
          </colgroup>
          <thead>
            <tr>
              <th>
                <Checkbox checked={allChecked} onChange={toggleAll} />
              </th>
              <th>日期 ↑</th>
              <th>凭证字号</th>
              <th>附单据</th>
              <th>摘要</th>
              <th>科目</th>
              <th style={{ textAlign: 'right' }}>借方金额</th>
              <th style={{ textAlign: 'right' }}>贷方金额</th>
              <th>制单人</th>
              <th>审核人</th>
              <th>操作</th>
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 && (
              <tr>
                <td colSpan={11} style={{ textAlign: 'center', padding: 24, color: '#86909c' }}>
                  当前期间没有凭证
                </td>
              </tr>
            )}
            {paged.map((v: any) => {
              const entries = v.entries?.length ? v.entries : [{ summary: v.summary, accountCode: '', accountName: '', debit: 0, credit: 0 }];
              return entries.map((entry: any, index: number) => {
                const first = index === 0;
                return (
                  <tr key={`${v.id}-${index}`} className={selected.includes(String(v.id)) ? 'selected' : ''}>
                    <td className="center">
                      {first && (
                        <Checkbox
                          checked={selected.includes(String(v.id))}
                          onChange={(checked) =>
                            setSelected((cur) =>
                              checked ? Array.from(new Set([...cur, String(v.id)])) : cur.filter((id) => id !== String(v.id))
                            )
                          }
                        />
                      )}
                    </td>
                    {first && (
                      <>
                        <td rowSpan={entries.length} className="center">{v.date}</td>
                        <td rowSpan={entries.length}>
                          <a onClick={() => setViewing(v)}>{v.number}</a>
                        </td>
                        <td rowSpan={entries.length} className="center">
                          {`${v.attachCount ?? v.attachments?.length ?? 0} 张`}
                        </td>
                      </>
                    )}
                    <td className="summary">{entry.summary || v.summary}</td>
                    <td>{`${entry.accountCode || ''} ${entry.accountName || ''}`.trim()}</td>
                    <td className="amount">{Number(entry.debit) ? money(Number(entry.debit)) : ''}</td>
                    <td className="amount">{Number(entry.credit) ? money(Number(entry.credit)) : ''}</td>
                    {first && (
                      <>
                        <td rowSpan={entries.length} className="center">{v.createdBy || '-'}</td>
                        <td rowSpan={entries.length} className="center">
                          {(voucherStatusText as any)[v.status] || v.status}
                        </td>
                        <td rowSpan={entries.length} className="center ops">
                          <a onClick={() => history.push(`/bookkeeping/voucher-new?edit=${v.id}`)}>修改</a>
                          <Popconfirm title={`删除凭证 ${v.number}？`} onOk={() => remove(v)}>
                            <a style={{ color: '#f53f3f' }}>删除</a>
                          </Popconfirm>
                          <a onClick={() => insertVoucher(v)}>插入</a>
                        </td>
                      </>
                    )}
                  </tr>
                );
              });
            })}
          </tbody>
        </table>
      </div>

      {/* 底部：共几条 + 分页 */}
      <div className="vch-footer">
        <span style={{ color: '#86909c', fontSize: 12 }}>
          借方合计 {money(totalDebit)} ／ 贷方合计 {money(totalCredit)} ／ {vouchers.length} 张凭证 · {entryCount} 条分录
        </span>
        <Space size={8}>
          <Button size="mini" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ‹
          </Button>
          <span style={{ fontSize: 12 }}>
            {page} / {totalPages}
          </span>
          <Button size="mini" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))}>
            ›
          </Button>
          <Select
            size="mini"
            value={pageSize}
            onChange={(v) => {
              setPageSize(Number(v));
              setPage(1);
            }}
            options={[50, 100, 200].map((n) => ({ label: `${n} 条/页`, value: n }))}
            style={{ width: 100 }}
          />
          <span style={{ color: '#86909c', fontSize: 12 }}>- {vouchers.length} 共 {vouchers.length} 条</span>
        </Space>
      </div>

      <Modal
        visible={!!viewing}
        title={viewing ? `凭证 ${viewing.number}` : ''}
        footer={null}
        onCancel={() => setViewing(null)}
        style={{ width: 760 }}
      >
        {viewing && (
          <div>
            <div style={{ marginBottom: 8 }}>
              日期：{viewing.date} · 摘要：{viewing.summary} · 状态：
              {(voucherStatusText as any)[viewing.status] || viewing.status}
            </div>
            <Table
              size="small"
              pagination={false}
              data={viewing.entries}
              rowKey={(r: any) => `${r.accountCode}-${r.debit}-${r.credit}`}
              columns={[
                { title: '摘要', dataIndex: 'summary' },
                { title: '科目', render: (_: any, r: any) => `${r.accountCode} ${r.accountName}` },
                { title: '借方', dataIndex: 'debit', align: 'right', render: (v: number) => (Number(v) ? money(v) : '') },
                { title: '贷方', dataIndex: 'credit', align: 'right', render: (v: number) => (Number(v) ? money(v) : '') },
              ]}
            />
            <div style={{ marginTop: 12, textAlign: 'right' }}>
              <Button onClick={() => window.print()}>打印</Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

const styles = `
.vch-toolbar {
  display: flex; align-items: center; justify-content: space-between;
  gap: 8px; padding: 8px 12px; background: #fff; border-bottom: 1px solid #e5e6eb;
}
.vch-toolbar .left, .vch-toolbar .right { display: flex; align-items: center; gap: 8px; }
.vch-toolbar .page-title { font-size: 14px; font-weight: 600; color: #1d2129; margin-right: 4px; }
.vch-table-wrap { background: #fff; }
.vch-table { width: 100%; border-collapse: collapse; table-layout: fixed; font-size: 13px; }
.vch-table th, .vch-table td { border: 1px solid #e5e6eb; padding: 6px 8px; vertical-align: middle; }
.vch-table thead th { background: #fafafa; font-weight: 600; color: #1d2129; text-align: center; }
.vch-table tbody tr:hover { background: #f7f8fa; }
.vch-table tbody tr.selected { background: #e8f3ff; }
.vch-table td.center { text-align: center; }
.vch-table td.summary { color: #1d2129; }
.vch-table td.amount { text-align: right; font-variant-numeric: tabular-nums; }
.vch-table td.ops { display: flex; flex-direction: column; gap: 2px; align-items: center; }
.vch-table td.ops a { font-size: 12px; }
.vch-footer {
  display: flex; align-items: center; justify-content: space-between;
  padding: 8px 12px; background: #fff; border-top: 1px solid #e5e6eb;
}
@media print {
  .vch-toolbar, .vch-footer { display: none; }
  .vch-table th, .vch-table td { border-color: #000; }
}
`;
