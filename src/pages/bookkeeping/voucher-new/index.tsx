import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  AutoComplete,
  Divider,
  Input,
  InputNumber,
  Message,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { enterpriseApi } from '@/utils/apiClient';
import { createCustomVoucher, formatMoney } from '@/bookkeeping/utils';
import type { Voucher } from '@/bookkeeping/types';

interface Row {
  key: string;
  summary: string;
  accountCode: string;
  accountName: string;
  debit?: number;
  credit?: number;
}


const CN_NUM = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
const CN_UNIT = ['', '拾', '佰', '仟'];
const CN_BIG = ['', '万', '亿', '兆'];

export function amountToChinese(n: number): string {
  if (!n) return '零元整';
  const neg = n < 0;
  let num = Math.round(Math.abs(n) * 100);
  const jiao = Math.floor((num % 100) / 10);
  const fen = num % 10;
  num = Math.floor(num / 100);

  let intStr = '';
  let group = 0;
  while (num > 0) {
    const part = num % 10000;
    let s = '';
    let p = part;
    let bit = 0;
    let zero = false;
    while (p > 0) {
      const d = p % 10;
      if (d === 0) {
        zero = true;
      } else {
        s = CN_NUM[d] + CN_UNIT[bit] + (zero ? '零' : '') + s;
        zero = false;
      }
      p = Math.floor(p / 10);
      bit += 1;
    }
    intStr = s + CN_BIG[group] + intStr;
    num = Math.floor(num / 10000);
    group += 1;
  }
  if (!intStr) intStr = '零';
  let out = `${neg ? '负' : ''}${intStr}元`;
  if (jiao === 0 && fen === 0) return `${out}整`;
  if (jiao) out += `${CN_NUM[jiao]}角`;
  if (fen) out += `${CN_NUM[fen]}分`;
  return out;
}
const emptyRow = (): Row => ({
  key: `r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
  summary: '',
  accountCode: '',
  accountName: '',
  debit: undefined,
  credit: undefined,
});

export default function VoucherNewPage() {
  const { enterprise, data, accounts, period, updateData, locked } = useEnterprise();
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [attachCount, setAttachCount] = useState<number>(0);
  const [rows, setRows] = useState<Row[]>([emptyRow(), emptyRow()]);
  const [error, setError] = useState('');
  const [tpls, setTpls] = useState<any[]>([]);
  const [tplId, setTplId] = useState<number | undefined>(undefined);
  const summaryRef = useRef<string>('');
  const gridRef = useRef<HTMLDivElement>(null);

  const periodEnd = useMemo(() => {
    const key = period?.key || '2026-01';
    const [y, m] = key.split('-').map(Number);
    return new Date(y, m, 0);
  }, [period]);

  useEffect(() => {
    setDate(periodEnd);
  }, [periodEnd]);

  useEffect(() => {
    enterpriseApi
      .templates()
      .then((res) => setTpls((res.items || []).filter((t) => (t.entries || []).length > 0)))
      .catch(() => undefined);
  }, []);

  // 常用摘要：从历史凭证里取，最多 50 条
  const summaryOptions = useMemo(() => {
    const set = new Set<string>();
    ((data as any).vouchers || []).forEach((v: any) => {
      if (v.summary) set.add(String(v.summary).slice(0, 40));
      (v.entries || []).forEach((e: any) => {
        if (e.summary) set.add(String(e.summary).slice(0, 40));
      });
    });
    return Array.from(set).slice(0, 50).map((v) => ({ value: v }));
  }, [data]);

  const applyTemplate = (id: number | undefined) => {
    setTplId(id);
    if (!id) return;
    const tpl = tpls.find((t) => t.id === id);
    if (!tpl) return;
    setRows(
      (tpl.entries || []).map((e: any, i: number) => ({
        key: `t-${Date.now()}-${i}`,
        summary: e.fabstract || tpl.summary_template || '',
        accountCode: e.accountNumber || '',
        accountName: e.accountName || '',
        debit: undefined,
        credit: undefined,
      }))
    );
    if (!summaryRef.current) summaryRef.current = tpl.summary_template || tpl.name || '';
  };
  useEffect(() => {
    const el = gridRef.current;
    if (!el) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== 'Tab') return;
      const target = e.target as HTMLElement;
      if (!target || !el.contains(target)) return;
      const inputs = Array.from(el.querySelectorAll('input')) as HTMLElement[];
      const idx = inputs.indexOf(target);
      if (idx < 0) return;
      const step = e.shiftKey ? -1 : 1;
      e.preventDefault();
      const next = inputs[idx + step];
      if (next) {
        next.focus();
        (next as HTMLInputElement).select?.();
      } else if (step > 0) {
        setRows((cur) => [...cur, emptyRow()]);
        setTimeout(() => {
          const more = Array.from(el.querySelectorAll('input')) as HTMLElement[];
          more[more.length - 1]?.focus();
        }, 60);
      }
    };
    el.addEventListener('keydown', onKey);
    return () => el.removeEventListener('keydown', onKey);
  }, []);
  const debitTotal = rows.reduce((s, r) => s + (Number(r.debit) || 0), 0);
  const creditTotal = rows.reduce((s, r) => s + (Number(r.credit) || 0), 0);
  const diff = Math.round((debitTotal - creditTotal) * 100) / 100;
  const balanced = Math.abs(diff) < 0.005;

  const accountOptions = useMemo(
    () =>
      (accounts || []).map((a) => ({
        label: `${a.code} ${a.name}`,
        value: a.code,
        name: a.name,
      })),
    [accounts]
  );

  const nextNumber = () => {
    const monthTag = (period?.key || '2026-01').replace('-', '');
    const list = (data.vouchers || []).filter((v) => (v.date || '').startsWith(period?.key || ''));
    return `记-${monthTag}-${String(list.length + 1).padStart(3, '0')}`;
  };

  const updateRow = (key: string, patch: Partial<Row>) =>
    setRows((current) => current.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const validate = (): string => {
    const filled = rows.filter((r) => r.accountCode || r.debit || r.credit);
    if (!filled.length) return '至少需要一行分录';
    for (const r of filled) {
      if (!r.accountCode) return '每一行都要选科目';
      if (!r.debit && !r.credit) return '每一行都要填借方或贷方金额';
    }
    if (!balanced) return `借贷不平衡，差额 ${formatMoney(diff)}`;
    return '';
  };

  const save = (andNew = false) => {
    const msg = validate();
    if (msg) {
      setError(msg);
      Message.error(msg);
      return;
    }
    setError('');
    const lines = rows
      .filter((r) => r.accountCode)
      .map((r) => ({
        accountCode: r.accountCode,
        debit: Number(r.debit) || 0,
        credit: Number(r.credit) || 0,
        summary: r.summary || summaryRef.current || '',
      }));
    try {
      const voucher: Voucher = createCustomVoucher(
        {
          date: date ? formatDate(date) : periodEnd.toISOString().slice(0, 10),
          summary: summaryRef.current || lines[0]?.summary || '手工凭证',
          lines,
          periodKey: period?.key || '',
        },
        data.vouchers,
        accounts
      );
      updateData((current) => ({
        ...current,
        vouchers: [{ ...voucher, attachCount } as any, ...current.vouchers],
      }));
      Message.success(`已保存 ${voucher.number}（${lines.length} 行分录）`);
      if (andNew) {
        setRows([emptyRow(), emptyRow()]);
        summaryRef.current = '';
        setAttachCount(0);
      }
    } catch (e) {
      Message.error(e instanceof Error ? e.message : '保存失败');
    }
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) {
        if (e.key.toLowerCase() === 's') {
          e.preventDefault();
          save(false);
        } else if (e.key.toLowerCase() === 'l') {
          e.preventDefault();
          Message.info('请在上方「凭证模板」里选一个模板');
        }
        return;
      }
      if (e.key === 'F12') {
        e.preventDefault();
        save(true);
      } else if (e.key === 'Escape') {
        setError('');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  const columns: any[] = [
    {
      title: '摘要',
      dataIndex: 'summary',
      width: 260,
      render: (_: any, r: Row) => (
        <AutoComplete
          data={summaryOptions}
          value={r.summary}
          placeholder="可留空继承首行"
          onChange={(v) => {
            if (rows[0]?.key === r.key) summaryRef.current = v;
            updateRow(r.key, { summary: v });
          }}
          onPressEnter={() => setRows((cur) => [...cur, emptyRow()])}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '会计科目',
      dataIndex: 'accountCode',
      render: (_: any, r: Row) => (
        <Select
          showSearch
          allowClear
          placeholder="输入编码或名称搜索"
          value={r.accountCode || undefined}
          options={accountOptions}
          filterOption={(input, option: any) =>
            String(option.props?.label || option.label || '').includes(input)
          }
          onChange={(v) => {
            const acc = (accounts || []).find((a) => a.code === v);
            updateRow(r.key, { accountCode: v || '', accountName: acc?.name || '' });
          }}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '借方金额',
      dataIndex: 'debit',
      width: 150,
      align: 'right',
      render: (_: any, r: Row) => (
        <InputNumber
          value={r.debit}
          precision={2}
          min={0}
          placeholder="0.00"
          onKeyDown={(e: any) => {
            if (e.key === '=' || e.key === '+' || e.key === '＝' || e.key === '＋') {
              e.preventDefault();
              const others = rows.filter((x) => x.key !== r.key);
              const otherDebit = others.reduce((s, x) => s + (Number(x.debit) || 0), 0);
              const otherCredit = others.reduce((s, x) => s + (Number(x.credit) || 0), 0);
              const need = Math.round((otherCredit - otherDebit) * 100) / 100;
              if (need > 0) updateRow(r.key, { debit: need, credit: undefined });
            }
          }}
          onChange={(v) => updateRow(r.key, { debit: Number(v) || undefined, credit: undefined })}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '贷方金额',
      dataIndex: 'credit',
      width: 150,
      align: 'right',
      render: (_: any, r: Row) => (
        <InputNumber
          value={r.credit}
          precision={2}
          min={0}
          placeholder="0.00"
          onKeyDown={(e: any) => {
            if (e.key === '=' || e.key === '+' || e.key === '＝' || e.key === '＋') {
              e.preventDefault();
              const others = rows.filter((x) => x.key !== r.key);
              const otherDebit = others.reduce((s, x) => s + (Number(x.debit) || 0), 0);
              const otherCredit = others.reduce((s, x) => s + (Number(x.credit) || 0), 0);
              const need = Math.round((otherDebit - otherCredit) * 100) / 100;
              if (need > 0) updateRow(r.key, { credit: need, debit: undefined });
            }
          }}
          onChange={(v) => updateRow(r.key, { credit: Number(v) || undefined, debit: undefined })}
          style={{ width: '100%' }}
        />
      ),
    },
    {
      title: '',
      width: 60,
      render: (_: any, r: Row) => (
        <Button
          type="text"
          icon={<IconDelete />}
          onClick={() => setRows((cur) => (cur.length > 1 ? cur.filter((x) => x.key !== r.key) : cur))}
        />
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <style>{`@media print { .no-print { display: none !important; } }`}</style>
      <Typography.Title heading={5}>录凭证</Typography.Title>
      <Typography.Text type="secondary">
        与金蝶在线会计的录凭证一致：凭证字/号、日期、附单据数、多行分录；保存前会校验借贷平衡。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space wrap size={16} className="no-print">
          <span>
            凭证字：<Tag color="arcoblue">记</Tag>
          </span>
          <span>
            凭证号：<b>{nextNumber()}</b>
          </span>
          <span>
            日期：
            <DatePicker value={date} onChange={(v) => setDate(v as any)} style={{ width: 150 }} />
          </span>
          <span>
            凭证模板：
            <Select
              allowClear
              showSearch
              placeholder="按模板生成"
              value={tplId}
              onChange={(v) => applyTemplate(v as number)}
              style={{ width: 220 }}
              options={tpls.map((t) => ({ label: t.name, value: t.id }))}
            />
          </span>
          <span>
            附单据：
            <InputNumber
              value={attachCount}
              min={0}
              precision={0}
              onChange={(v) => setAttachCount(Number(v) || 0)}
              style={{ width: 90 }}
            />
            张
          </span>
        </Space>

        <Divider style={{ margin: '12px 0' }} />

        <div className="entry-grid" ref={gridRef}>
        <Table
          rowKey="key"
          pagination={false}
          data={rows}
          columns={columns}
          size="small"
          footer={() => (
            <Space style={{ width: '100%', justifyContent: 'flex-end' }}>
              <span>
                合计：借 <b>{formatMoney(debitTotal)}</b> / 贷 <b>{formatMoney(creditTotal)}</b>
              </span>
              {balanced ? <Tag color="green">平衡</Tag> : <Tag color="red">差 {formatMoney(diff)}</Tag>}
              <span style={{ color: '#86909c' }}>{amountToChinese(debitTotal)}</span>
            </Space>
          )}
        />
        </div>

        {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

        <Space style={{ marginTop: 16 }} className="no-print">
          <Button type="primary" onClick={() => save(false)} disabled={locked}>
            保存
          </Button>
          <Button onClick={() => save(true)} disabled={locked}>
            保存并新增
          </Button>
          <Button
            onClick={() => {
              setRows([...rows.map((r) => ({ ...r })), emptyRow()]);
              Message.info('已复制当前分录到本单');
            }}
          >
            复制到新单
          </Button>
          <Button icon={<IconPlus />} onClick={() => setRows((cur) => [...cur, emptyRow()])}>
            增行
          </Button>
          <Button onClick={() => window.print()}>打印</Button>
        </Space>
      </Card>

      <Card style={{ marginTop: 12 }} title="快捷键与习惯">
        <Typography.Text type="secondary">
          在摘要里按 Enter 自动增行；科目支持输入编码或名称搜索；借贷不平衡时保存会被拦截。
          保存后可在「凭证册」里查阅、打印、上传发票影像。
        </Typography.Text>
      </Card>
    </div>
  );
}

function formatDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
