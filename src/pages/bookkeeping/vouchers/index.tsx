import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Checkbox,
  DatePicker,
  Dropdown,
  Form,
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
import { getUser } from '@/utils/auth';

function periodOptions() {
  return Array.from({ length: 12 }).map((_, i) => {
    const month = String(i + 1).padStart(2, '0');
    return { label: `2026-${month}`, value: `2026-${month}` };
  });
}

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * 查凭证：逆向自金蝶 voucher-list.jsp
 * 过滤项（JS 里的 filter-* 控件）：凭证字 mark / 凭证号 num / 摘要 summary / 科目 subject /
 *   金额 fromAmount-toAmount / 审核状态 status / 制单人 userName / 期间 fromPeriod-toPeriod
 * 菜单：复制▾ 打印▾ 审核▾ 更多▾（凭证号整理 / 凭证号移动 / 导入凭证 / 导出列表 / 批量删除 / 凭证合并 / 凭证合并设置）
 * 列宽（实测 DOM）：25 / 85 / 85 / 85 / 310 / 463 / 105 / 105 / 85 / 85 / 55
 */
export default function VoucherListPage() {
  const { enterprise, data, allData, period, updateData, updateAllData, log } = useEnterprise() as any;
  const history = useHistory();
  const [filters, setFilters] = useState<any>({});
  const [periodOpen, setPeriodOpen] = useState(false);
  const [selYear, setSelYear] = useState<number>(Number((period?.key || '2026-11').slice(0, 4)));
  const [selMonth, setSelMonth] = useState<number>(Number((period?.key || '2026-11').slice(5, 7)));
  const [filterOpen, setFilterOpen] = useState(false);
  const [form] = Form.useForm();
  const [selected, setSelected] = useState<string[]>([]);
  const [viewing, setViewing] = useState<any>(null);
  const [page, setPage] = useState(1);
  // 页签来回切换时保住查询条件：存 sessionStorage，回来直接恢复
  const VOUCHER_VIEW_KEY = 'vl_vouchers_view';
  const savedView = (() => {
    try {
      return JSON.parse(sessionStorage.getItem(VOUCHER_VIEW_KEY) || 'null');
    } catch {
      return null;
    }
  })();
  const [pageSize, setPageSize] = useState(100);

  useEffect(() => {
    if (!savedView) return;
    if (savedView.filters) setFilters(savedView.filters);
    if (savedView.selYear) setSelYear(savedView.selYear);
    if (savedView.selMonth) setSelMonth(savedView.selMonth);
    if (savedView.page) setPage(savedView.page);
    if (savedView.pageSize) setPageSize(savedView.pageSize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(
        VOUCHER_VIEW_KEY,
        JSON.stringify({ filters, selYear, selMonth, page, pageSize })
      );
    } catch {
      /* ignore */
    }
  }, [filters, selYear, selMonth, page, pageSize]);
  const [mergeCfgOpen, setMergeCfgOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveTo, setMoveTo] = useState('');

  const periodKey = period?.key || '';
  /** 上一期 / 下一期：跨年自动进位 */
  const goPeriod = (delta: number) => {
    let month = selMonth + delta;
    let year = selYear;
    if (month < 1) {
      month = 12;
      year -= 1;
    } else if (month > 12) {
      month = 1;
      year += 1;
    }
    setSelMonth(month);
    setSelYear(year);
    setPage(1);
  };
  // 查凭证要查历史各期，必须用未按期间切片的原始数据
  const rawVouchers: any[] = (allData?.[enterprise?.id]?.vouchers || []) as any[];
  const patchAll = (fn: (cur: any) => any) =>
    updateAllData
      ? updateAllData(fn)
      : updateData(fn);

  // 金蝶的期间控件是「年 + 期」，不是日期区间
  const selectedPeriod = `${selYear}-${String(selMonth).padStart(2, '0')}`;
  const periodLabel = `${selYear}年第${selMonth}期`;

  const vouchers = useMemo(() => {
    return rawVouchers
      .filter((v: any) => {
        const day = String(v.date || '');
        const month = day.slice(0, 7);
        const fromPeriod = (filters as any)?.fromPeriod;
        const toPeriod = (filters as any)?.toPeriod;
        if (fromPeriod || toPeriod) {
          if (fromPeriod && month < fromPeriod) return false;
          if (toPeriod && month > toPeriod) return false;
        } else if (!day.startsWith(selectedPeriod)) {
          return false;
        }

        const f = filters || {};
        if (f.mark && !String(v.number || '').startsWith(`${f.mark}-`)) return false;
        if (f.num && !String(v.number || '').endsWith(`-${String(f.num).padStart(3, '0')}`)) return false;
        if (f.status === 'draft' && v.status !== 'draft') return false;
        if (f.status === 'audited' && v.status !== 'audited') return false;
        if (f.status === 'posted' && v.status !== 'posted') return false;
        if (f.userName && !String(v.createdBy || '').includes(f.userName)) return false;
        if (f.summary && !(v.entries || []).some((e: any) => String(e.summary || v.summary).includes(f.summary))) return false;
        if (f.subject && !(v.entries || []).some((e: any) => `${e.accountCode} ${e.accountName}`.includes(f.subject))) return false;
        if (f.fromAmount || f.toAmount) {
          const debit = (v.entries || []).reduce((s: number, e: any) => s + (Number(e.debit) || 0), 0);
          const from = Number(f.fromAmount || 0);
          const to = Number(f.toAmount || Number.MAX_SAFE_INTEGER);
          if (debit < from || debit > to) return false;
        }
        return true;
      })
      .slice()
      .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)));
  }, [rawVouchers, selectedPeriod, filters]);

  const paged = useMemo(() => {
    const start = (page - 1) * pageSize;
    return vouchers.slice(start, start + pageSize);
  }, [vouchers, page, pageSize]);
  const totalPages = Math.max(1, Math.ceil(vouchers.length / pageSize));
  const allChecked = paged.length > 0 && paged.every((v: any) => selected.includes(String(v.id)));
  const selectedVouchers = () => rawVouchers.filter((v: any) => selected.includes(String(v.id)));

  const totalDebit = vouchers.reduce(
    (s: number, v: any) => s + (v.entries || []).reduce((x: number, e: any) => x + (Number(e.debit) || 0), 0),
    0
  );
  const totalCredit = vouchers.reduce(
    (s: number, v: any) => s + (v.entries || []).reduce((x: number, e: any) => x + (Number(e.credit) || 0), 0),
    0
  );

  const toggleAll = () => {
    if (allChecked) setSelected((cur) => cur.filter((id) => !paged.some((v: any) => String(v.id) === id)));
    else setSelected((cur) => Array.from(new Set([...cur, ...paged.map((v: any) => String(v.id))])));
  };

  const setStatus = (from: string | string[], to: string, label: string) => {
    const fromSet = new Set(Array.isArray(from) ? from : [from]);
    const ids = new Set(selected);
    if (!ids.size) {
      Message.info(`请先选择你想要${label}的凭证！`);
      return;
    }
    const targets = rawVouchers.filter((v: any) => ids.has(v.id) && fromSet.has(v.status));
    if (!targets.length) {
      Message.warning(`所选凭证状态不符，无法${label}`);
      return;
    }
    const reviewer = getUser()?.display_name || getUser()?.account || '当前用户';
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    patchAll((current: any) => ({
      ...current,
      vouchers: current.vouchers.map((v: any) =>
        ids.has(v.id) && fromSet.has(v.status)
          ? {
              ...v,
              status: to,
              reviewedBy: to === 'audited' ? reviewer : '',
              reviewedAt: to === 'audited' ? now : '',
            }
          : v
      ),
    }));
    log?.(label, `${targets.length} 张`);
    Message.success(`${label}成功 ${targets.length} 张`);
    setSelected([]);
  };

  const buildNumber = async (word = '记', month = periodKey) => {
    const tag = month.replace('-', '');
    try {
      const res: any = await enterpriseApi.nextVoucherNumber(month, word);
      return `${word}-${tag}-${String(res.next).padStart(3, '0')}`;
    } catch {
      return `${word}-${tag}-${String(rawVouchers.length + 1).padStart(3, '0')}`;
    }
  };

  const copyVouchers = async () => {
    const picked = selectedVouchers();
    if (!picked.length) {
      Message.info('请选择要复制的凭证！');
      return;
    }
    // 金蝶「复制凭证」是复制到指定月份；这里默认复制到当前期间，号由服务端取
    const copies = [];
    for (const v of picked) {
      const number = await buildNumber(String(v.number || '记').split('-')[0], periodKey);
      copies.push({
        ...v,
        id: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        number,
        date: `${periodKey}-01`,
        status: 'draft',
        entries: (v.entries || []).map((e: any, i: number) => ({ ...e, id: `${number}-c${i}` })),
      });
    }
    patchAll((current: any) => ({ ...current, vouchers: [...copies, ...current.vouchers] }));
    Message.success(`复制成功 ${copies.length} 张（已复制到 ${periodKey}）`);
    setSelected([]);
  };

  /** 凭证号整理：按日期顺序把本期间凭证重新编号 */
  const renumber = () => {
    const list = rawVouchers
      .filter((v: any) => String(v.date || '').startsWith(periodKey))
      .slice()
      .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)));
    const counters = new Map<string, number>();
    const updates = new Map<string, string>();
    list.forEach((v: any) => {
      const word = String(v.number || '记').split('-')[0];
      const next = (counters.get(word) || 0) + 1;
      counters.set(word, next);
      updates.set(String(v.id), `${word}-${periodKey.replace('-', '')}-${String(next).padStart(3, '0')}`);
    });
    patchAll((current: any) => ({
      ...current,
      vouchers: current.vouchers.map((v: any) =>
        updates.has(String(v.id)) ? { ...v, number: updates.get(String(v.id)) } : v
      ),
    }));
    log?.('凭证号整理', `${updates.size} 张`);
    Message.success(`已整理 ${updates.size} 张凭证的凭证号`);
  };

  /** 凭证号移动：把选中的一张凭证移到指定号，其它顺延 */
  const doMove = () => {
    const picked = selectedVouchers();
    if (picked.length !== 1) {
      Message.info('请选择一张凭证再移动号');
      return;
    }
    const target = Number(moveTo);
    if (!Number.isFinite(target) || target <= 0) {
      Message.error('请输入目标凭证号');
      return;
    }
    const v = picked[0];
    const word = String(v.number || '记').split('-')[0];
    const tag = String(v.number || '').split('-')[1];
    const list = rawVouchers
      .filter((x: any) => String(x.number || '').startsWith(`${word}-${tag}-`) && x.id !== v.id)
      .slice()
      .sort((a: any, b: any) => String(a.number).localeCompare(String(b.number)));
    const ordered = [...list];
    ordered.splice(Math.min(target - 1, ordered.length), 0, v);
    const updates = new Map<string, string>();
    ordered.forEach((x: any, i: number) => updates.set(String(x.id), `${word}-${tag}-${String(i + 1).padStart(3, '0')}`));
    patchAll((current: any) => ({
      ...current,
      vouchers: current.vouchers.map((x: any) =>
        updates.has(String(x.id)) ? { ...x, number: updates.get(String(x.id)) } : x
      ),
    }));
    Message.success(`已把 ${v.number} 移动到 ${word}-${tag}-${String(target).padStart(3, '0')}`);
    setMoveOpen(false);
    setSelected([]);
  };

  const insertVoucher = async (v: any) => {
    const word = String(v.number || '记').split('-')[0];
    const month = String(v.date).slice(0, 7);
    const number = await buildNumber(word, month);
    patchAll((current: any) => ({
      ...current,
      vouchers: [
        { id: `v-${Date.now()}`, number, date: v.date, summary: '插入的凭证', status: 'draft', source: 'manual', entries: [] },
        ...current.vouchers,
      ],
    }));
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
    patchAll((current: any) => ({
      ...current,
      vouchers: [
        { id: `v-${Date.now()}`, number, date: v.date, summary: `冲销 ${v.number}`, status: 'draft', source: 'manual', entries },
        ...current.vouchers,
      ],
    }));
    Message.success('冲销成功');
  };

  const mergeSelected = async () => {
    const picked = selectedVouchers();
    if (picked.length < 2) {
      Message.info('请勾选两张以上凭证进行合并！');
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
    patchAll((current: any) => ({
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
    Message.success(`合并成功 ${number}`);
    setSelected([]);
  };

  const remove = (v: any) => {
    patchAll((current: any) => {
      const result = removeVoucher(current.vouchers, current.invoices, v.id);
      return { ...current, vouchers: result.vouchers, invoices: result.invoices };
    });
    log?.('删除凭证', v.number);
    Message.success('已删除，可在回收站恢复');
  };

  const batchDelete = () => {
    const picked = selectedVouchers();
    if (!picked.length) {
      Message.info('请先选择你想要删除的凭证！');
      return;
    }
    Modal.confirm({
      title: `批量删除 ${picked.length} 张凭证？`,
      content: '删除后进入回收站，可恢复。',
      okButtonProps: { status: 'danger' },
      onOk: () => {
        let current = { vouchers: rawVouchers, invoices: (allData?.[enterprise?.id]?.invoices || []) as any[] };
        picked.forEach((v: any) => {
          current = removeVoucher(current.vouchers, current.invoices, v.id);
        });
        updateData((c: any) => ({ ...c, vouchers: current.vouchers, invoices: current.invoices }));
        Message.success(`已删除 ${picked.length} 张`);
        setSelected([]);
      },
    });
  };

  const exportList = () => {
    if (!vouchers.length) {
      Message.info('没有需要导出的数据哦！');
      return;
    }
    const { headers, rows } = buildVoucherEntriesCsv(vouchers as any);
    downloadCsv(`凭证-${periodKey}.csv`, headers, rows);
  };

  const printList = () => {
    if (!vouchers.length) {
      Message.info('没有需要打印的数据哦！');
      return;
    }
    window.print();
  };

  const openFilter = () => {
    form.setFieldsValue(filters);
    setFilterOpen(true);
  };

  const applyFilter = async () => {
    const values = await form.validate();
    setFilters(values || {});
    setFilterOpen(false);
    setPage(1);
  };

  return (
    <div style={{ padding: 0, background: 'var(--color-fill-2)', minHeight: 'calc(100vh - 60px)' }}>
      <style>{styles}</style>

      <div className="vch-toolbar">
        <div className="left">
          <span className="page-title">查凭证</span>
          <Dropdown
            trigger="click"
            position="bl"
            droplist={
              <div className="period-panel">
                <div className="row">
                  <span className="label">年份</span>
                  <Select
                    size="small"
                    value={selYear}
                    onChange={(v) => {
                      setSelYear(Number(v));
                      setPage(1);
                    }}
                    options={[2024, 2025, 2026, 2027, 2028].map((y) => ({ label: `${y}年`, value: y }))}
                    style={{ width: 110 }}
                  />
                  <span className="label">期间</span>
                  <Select
                    size="small"
                    value={selMonth}
                    onChange={(v) => {
                      setSelMonth(Number(v));
                      setPage(1);
                    }}
                    options={Array.from({ length: 12 }).map((_, i) => ({ label: `第${i + 1}期`, value: i + 1 }))}
                    style={{ width: 100 }}
                  />
                </div>
                <div className="row quick">
                  <a onClick={() => goPeriod(-1)}>‹ 上一期</a>
                  <a onClick={() => goPeriod(1)}>下一期 ›</a>
                  {[1, 4, 7, 10].map((m) => (
                    <a
                      key={m}
                      onClick={() => {
                        setSelMonth(m);
                        setPage(1);
                      }}
                    >
                      第{m}期
                    </a>
                  ))}
                </div>
                <div className="row hint">{periodLabel}（{selectedPeriod}）</div>
              </div>
            }
          >
            <Button size="small">{periodLabel} ▾</Button>
          </Dropdown>
          <Button size="small" onClick={openFilter}>
            快捷查询
          </Button>
          <Button
            size="small"
            onClick={() => {
              setFilters({});
              setPage(1);
              form.resetFields();
            }}
          >
            刷新
          </Button>
          {Object.keys(filters || {}).length > 0 && <Tag color="arcoblue">已筛选</Tag>}
        </div>
        <div className="right">
          <Button type="primary" size="small" onClick={() => history.push('/bookkeeping/voucher-new')}>
            新增
          </Button>
          <Dropdown
            droplist={
              <Menu onClickMenuItem={(key) => (key === 'copy' ? copyVouchers() : undefined)}>
                <Menu.Item key="copy">复制凭证</Menu.Item>
              </Menu>
            }
          >
            <Button size="small">复制 ▾</Button>
          </Dropdown>
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'print') printList();
                }}
              >
                <Menu.Item key="print">打印凭证</Menu.Item>
              </Menu>
            }
          >
            <Button size="small">打印 ▾</Button>
          </Dropdown>
          <Button size="small" onClick={exportList}>
            导出
          </Button>
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'audit') setStatus(['draft', 'posted'], 'audited', '审核凭证');
                  if (key === 'unaudit') setStatus(['audited'], 'posted', '反审核凭证');
                }}
              >
                <Menu.Item key="audit">审核凭证</Menu.Item>
                <Menu.Item key="unaudit">反审核凭证</Menu.Item>
              </Menu>
            }
          >
            <Button size="small">审核 ▾</Button>
          </Dropdown>
          <Dropdown
            droplist={
              <Menu
                onClickMenuItem={(key) => {
                  if (key === 'renumber') renumber();
                  if (key === 'move') setMoveOpen(true);
                  if (key === 'import') history.push('/bookkeeping/import');
                  if (key === 'export') exportList();
                  if (key === 'batch-delete') batchDelete();
                  if (key === 'merge') mergeSelected();
                  if (key === 'merge-cfg') setMergeCfgOpen(true);
                }}
              >
                <Menu.Item key="renumber">凭证号整理</Menu.Item>
                <Menu.Item key="move">凭证号移动</Menu.Item>
                <Menu.Item key="import">导入凭证</Menu.Item>
                <Menu.Item key="export">导出列表</Menu.Item>
                <Menu.Item key="batch-delete">批量删除</Menu.Item>
                <Menu.Item key="merge">凭证合并</Menu.Item>
                <Menu.Item key="merge-cfg">凭证合并设置</Menu.Item>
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

      <div className="vch-table-wrap">
        <table className="vch-table">
          <colgroup>
            <col style={{ width: 25 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 310 }} />
            <col style={{ width: 463 }} />
            <col style={{ width: 105 }} />
            <col style={{ width: 105 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 85 }} />
            <col style={{ width: 55 }} />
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
                <td colSpan={11} style={{ textAlign: 'center', padding: 24, color: 'var(--color-text-3)' }}>
                  当前条件没有凭证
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
                          <a onClick={() => history.push(`/bookkeeping/voucher-new?edit=${v.id}`)}>{v.number}</a>
                        </td>
                        <td rowSpan={entries.length} className="center">{`${v.attachCount ?? v.attachments?.length ?? 0} 张`}</td>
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
                          {v.reviewedBy || (v.status === 'audited' ? '已审核' : '-')}
                        </td>
                        <td rowSpan={entries.length} className="center ops">
                          <a
                            onClick={() => {
                              if (v.status === 'audited') {
                                Message.warning('已审核凭证需先反审核才能修改');
                                return;
                              }
                              history.push(`/bookkeeping/voucher-new?edit=${v.id}`);
                            }}
                          >
                            修改
                          </a>
                          <Popconfirm
                            title={`删除凭证 ${v.number}？`}
                            onOk={() => {
                              if (v.status === 'audited') {
                                Message.warning('已审核凭证需先反审核才能删除');
                                return;
                              }
                              remove(v);
                            }}
                          >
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

      <div className="vch-footer">
        <span style={{ color: 'var(--color-text-3)', fontSize: 12 }}>
          借方合计 {money(totalDebit)} ／ 贷方合计 {money(totalCredit)} ／ {vouchers.length} 张凭证
        </span>
        <Space size={8}>
          <Button size="mini" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            ‹
          </Button>
          <Input
            size="mini"
            value={String(page)}
            onChange={(v) => {
              const n = Number(v);
              if (n >= 1 && n <= totalPages) setPage(n);
            }}
            style={{ width: 60 }}
          />
          <span style={{ fontSize: 12 }}>共 {totalPages} 页</span>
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
            options={[100, 200, 500].map((n) => ({ label: String(n), value: n }))}
            style={{ width: 80 }}
          />
          <span style={{ color: 'var(--color-text-3)', fontSize: 12 }}>
            {vouchers.length ? `${(page - 1) * pageSize + 1} - ${Math.min(page * pageSize, vouchers.length)}` : '0'} 共 {vouchers.length} 条
          </span>
        </Space>
      </div>

      {/* 快捷查询：字段与金蝶 filter-* 一致 */}
      <Modal
        visible={filterOpen}
        title="快捷查询"
        onCancel={() => setFilterOpen(false)}
        onOk={applyFilter}
        okText="查询"
        cancelText="重置"
        style={{ width: 640 }}
      >
        <Form form={form} layout="vertical">
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item label="期间从" field="fromPeriod" style={{ width: 160 }}>
              <Select
                allowClear
                options={periodOptions()}
                placeholder="不限"
              />
            </Form.Item>
            <Form.Item label="期间到" field="toPeriod" style={{ width: 160 }}>
              <Select allowClear options={periodOptions()} placeholder="不限" />
            </Form.Item>
          </Space>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item label="凭证字" field="mark" style={{ width: 120 }}>
              <Input placeholder="记" />
            </Form.Item>
            <Form.Item label="凭证号" field="num" style={{ width: 120 }}>
              <Input placeholder="1" />
            </Form.Item>
            <Form.Item label="审核状态" field="status" style={{ width: 160 }}>
              <Select
                allowClear
                options={[
                  { label: '未审核', value: 'draft' },
                  { label: '已审核', value: 'audited' },
                  { label: '已记账', value: 'posted' },
                ]}
              />
            </Form.Item>
            <Form.Item label="制单人" field="userName" style={{ width: 140 }}>
              <Input />
            </Form.Item>
          </Space>
          <Form.Item label="摘要包含" field="summary">
            <Input placeholder="如 工资" />
          </Form.Item>
          <Form.Item label="科目包含" field="subject">
            <Input placeholder="如 管理费用 / 5602" />
          </Form.Item>
          <Space size={12} style={{ display: 'flex' }}>
            <Form.Item label="金额从" field="fromAmount" style={{ width: 200 }}>
              <Input />
            </Form.Item>
            <Form.Item label="金额到" field="toAmount" style={{ width: 200 }}>
              <Input />
            </Form.Item>
          </Space>
        </Form>
      </Modal>

      {/* 凭证号移动 */}
      <Modal
        visible={moveOpen}
        title="凭证号移动"
        onCancel={() => setMoveOpen(false)}
        onOk={doMove}
        okText="移动"
        style={{ width: 420 }}
      >
        <div style={{ marginBottom: 8, color: 'var(--color-text-3)', fontSize: 12 }}>
          选中一张凭证后，输入目标号，其余凭证顺延。
        </div>
        <Input value={moveTo} onChange={setMoveTo} placeholder="目标凭证号，如 2" />
      </Modal>

      {/* 凭证合并设置 */}
      <Modal visible={mergeCfgOpen} title="凭证合并设置" onCancel={() => setMergeCfgOpen(false)} footer={null} style={{ width: 520 }}>
        <div style={{ lineHeight: 1.9, fontSize: 13 }}>
          <div>· 合并条件：同一日期、同一凭证字</div>
          <div>· 合并方式：把多张凭证的分录按顺序拼接成一张</div>
          <div>· 合并后：原凭证删除，新凭证号由服务端按期间顺序取号</div>
          <div>· 未审核/已审核凭证都可合并；已记账的凭证建议先取消记账</div>
        </div>
      </Modal>

    </div>
  );
}

const styles = `
.vch-toolbar { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:8px 12px; background:var(--color-bg-2); border-bottom:1px solid var(--color-border-2); }
.vch-toolbar .left, .vch-toolbar .right { display:flex; align-items:center; gap:8px; }
.vch-toolbar .page-title { font-size:14px; font-weight:600; color:var(--color-text-1); margin-right:4px; }
.vch-table-wrap { background:var(--color-bg-2); overflow-x:auto; }
.vch-table { width:100%; min-width:1400px; border-collapse:collapse; table-layout:fixed; font-size:13px; }
.vch-table th, .vch-table td { border:1px solid var(--color-border-2); padding:6px 8px; vertical-align:middle; }
.vch-table thead th { background:var(--color-fill-1); font-weight:600; color:var(--color-text-1); text-align:center; }
.vch-table tbody tr:hover { background:var(--color-fill-2); }
.vch-table tbody tr.selected { background:#e8f3ff; }
.vch-table td.center { text-align:center; }
.vch-table td.amount { text-align:right; font-variant-numeric:tabular-nums; }
.vch-table td.ops { }
.vch-table td.ops a { display:block; font-size:12px; line-height:18px; }
.period-panel { background:var(--color-bg-2); border:1px solid var(--color-border-2); border-radius:4px; padding:10px 12px; box-shadow:0 4px 16px rgba(0,0,0,.08); min-width:300px; }
.period-panel .row { display:flex; align-items:center; gap:8px; }
.period-panel .row + .row { margin-top:8px; }
.period-panel .label { color:var(--color-text-3); font-size:12px; }
.period-panel .quick a { font-size:12px; margin-right:10px; }
.period-panel .hint { color:var(--color-text-3); font-size:12px; }
.vch-footer { display:flex; align-items:center; justify-content:space-between; padding:8px 12px; background:var(--color-bg-2); border-top:1px solid var(--color-border-2); }
@media print { .vch-toolbar, .vch-footer { display:none; } .vch-table th, .vch-table td { border-color:#000; } }
`;
