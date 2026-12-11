import React, { useMemo, useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Input,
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
import { formatDate, formatMoney, removeVoucher, voucherStatusText } from '@/bookkeeping/utils';
import { buildVoucherEntriesCsv, downloadCsv } from '@/bookkeeping/export';
import { enterpriseApi } from '@/utils/apiClient';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 查凭证：对应账簿「查凭证」，带筛选、查看、复制、打印、导出、删除 */
export default function VoucherListPage() {
  const { data, period, updateData, log } = useEnterprise() as any;
  const history = useHistory();
  const [keyword, setKeyword] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [dateRange, setDateRange] = useState<any>(undefined);
  const [viewing, setViewing] = useState<any>(null);
  const [selected, setSelected] = useState<string[]>([]);

  const vouchers = useMemo(() => {
    const all = (data?.vouchers || []).filter((v: any) => (v.date || '').startsWith(period?.key || ''));
    return all.filter((v: any) => {
      if (keyword) {
        const hit = [v.number, v.summary, ...(v.entries || []).map((e: any) => `${e.accountCode} ${e.accountName} ${e.summary}`)]
          .join(' ')
          .includes(keyword);
        if (!hit) return false;
      }
      if (accountFilter && !(v.entries || []).some((e: any) => String(e.accountCode).startsWith(accountFilter))) return false;
      if (dateRange && dateRange.length === 2) {
        const [from, to] = dateRange.map((d: any) => (d ? new Date(d).getTime() : 0));
        const t = new Date(v.date).getTime();
        if (t < from || t > to) return false;
      }
      return true;
    });
  }, [data, period, keyword, accountFilter, dateRange]);

  const accountOptions = useMemo(() => {
    const map = new Map<string, { label: string; value: string }>();
    (data?.vouchers || []).forEach((v: any) =>
      (v.entries || []).forEach((e: any) => {
        if (!map.has(e.accountCode)) {
          map.set(e.accountCode, { label: `${e.accountCode} ${e.accountName}`, value: e.accountCode });
        }
      })
    );
    return Array.from(map.values());
  }, [data]);

  const totalDebit = vouchers.reduce((s: number, v: any) => s + v.entries.reduce((x: number, e: any) => x + (e.debit || 0), 0), 0);

  const setStatus = (from: string, to: string, label: string) => {
    const ids = new Set(selected);
    if (!ids.size) {
      Message.info('请先勾选凭证');
      return;
    }
    const targets = (data?.vouchers || []).filter((v: any) => ids.has(v.id) && v.status === from);
    if (!targets.length) {
      Message.warning(`所选凭证里没有「${voucherStatusText[from as keyof typeof voucherStatusText]}」状态的`);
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
  const buildNumber = async (word = '记') => {
    const key = period?.key || '2026-11';
    const tag = key.replace('-', '');
    try {
      const res: any = await enterpriseApi.nextVoucherNumber(key, word);
      return `${word}-${tag}-${String(res.next).padStart(3, '0')}`;
    } catch {
      const count = (data?.vouchers || []).filter((v: any) => (v.date || '').startsWith(key)).length;
      return `${word}-${tag}-${String(count + 1).padStart(3, '0')}`;
    }
  };

  /** 冲销：生成一张借贷方向相反、摘要带「冲销」的凭证 */
  const writeOff = async (v: any) => {
    const number = await buildNumber(String(v.number || '记').split('-')[0]);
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
        {
          id: `v-${Date.now()}`,
          number,
          date: v.date,
          summary: `冲销 ${v.number}`,
          status: 'draft',
          source: 'manual',
          entries,
        },
        ...current.vouchers,
      ],
    }));
    log?.('冲销凭证', `${v.number} → ${number}`);
    Message.success(`已生成冲销凭证 ${number}`);
  };

  /** 合并：把选中的多张凭证并成一张（日期必须相同） */
  const mergeSelected = async () => {
    const picked = (data?.vouchers || []).filter((v: any) => selected.includes(v.id));
    if (picked.length < 2) {
      Message.info('至少选两张凭证');
      return;
    }
    const dates = new Set(picked.map((v: any) => v.date));
    if (dates.size > 1) {
      Message.error('只能合并日期相同的凭证');
      return;
    }
    const word = String(picked[0].number || '记').split('-')[0];
    const number = await buildNumber(word);
    const entries = picked.flatMap((v: any) =>
      (v.entries || []).map((e: any, i: number) => ({
        ...e,
        id: `${number}-m${entriesSafe(v)}-${i}`,
      }))
    );
    const merged = {
      id: `v-${Date.now()}`,
      number,
      date: picked[0].date,
      summary: `合并 ${picked.map((v: any) => v.number).join('、')}`.slice(0, 80),
      status: 'draft',
      source: 'manual',
      entries,
    };
    updateData((current: any) => ({
      ...current,
      vouchers: [merged, ...current.vouchers.filter((v: any) => !selected.includes(v.id))],
    }));
    log?.('合并凭证', `${picked.length} 张 → ${number}`);
    Message.success(`已合并为 ${number}`);
    setSelected([]);
  };

  const entriesSafe = (v: any) => String(v.id).replace(/[^a-zA-Z0-9]/g, '').slice(-6);
  const remove = (v: any) => {
    Modal.confirm({
      title: `删除凭证 ${v.number}？`,
      content: '删除后进入回收站，可在回收站恢复。',
      okText: '删除',
      okButtonProps: { status: 'danger' },
      onOk: () => {
        updateData((current: any) => {
          const result = removeVoucher(current.vouchers, current.invoices, v.id);
          return { ...current, vouchers: result.vouchers, invoices: result.invoices };
        });
        log?.('删除凭证', v.number);
        Message.success('已删除');
      },
    });
  };

  const copyVoucher = (v: any) => {
    const next = {
      ...v,
      id: `v-${Date.now()}`,
      number: `${v.number}-复制`,
      createdAt: new Date().toISOString(),
    };
    updateData((current: any) => ({ ...current, vouchers: [next, ...current.vouchers] }));
    Message.success('已复制为一张新凭证');
  };

  const columns: any[] = [
    { title: '凭证字号', dataIndex: 'number', width: 170 },
    { title: '日期', dataIndex: 'date', width: 110, render: (d: string) => formatDate(d) },
    { title: '摘要', dataIndex: 'summary', ellipsis: true },
    {
      title: '科目',
      render: (_: any, v: any) => (v.entries?.[0] ? `${v.entries[0].accountCode} ${v.entries[0].accountName}` : ''),
      width: 220,
    },
    {
      title: '借方合计',
      align: 'right',
      width: 130,
      render: (_: any, v: any) => money(v.entries.reduce((s: number, e: any) => s + (e.debit || 0), 0)),
    },
    {
      title: '贷方合计',
      align: 'right',
      width: 130,
      render: (_: any, v: any) => money(v.entries.reduce((s: number, e: any) => s + (e.credit || 0), 0)),
    },
    {
      title: '附单据',
      width: 90,
      render: (_: any, v: any) => v.attachCount ?? (v.attachments?.length || 0),
    },
    {
      title: '状态',
      width: 90,
      render: (_: any, v: any) => {
        const map: Record<string, string> = { draft: 'orange', audited: 'blue', posted: 'green' };
        const label = (voucherStatusText as any)[v.status] || v.status;
        return <Tag color={map[v.status] || 'gray'}>{label}</Tag>;
      },
    },
    {
      title: '操作',
      width: 200,
      render: (_: any, v: any) => (
        <Space size={8}>
          <a onClick={() => setViewing(v)}>查看</a>
          <a onClick={() => copyVoucher(v)}>复制</a>
          <a onClick={() => writeOff(v)}>冲销</a>
          <Popconfirm title="确认删除？" onOk={() => remove(v)}>
            <a style={{ color: '#f53f3f' }}>删除</a>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>查凭证</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「查凭证」：按期间、关键字、科目、日期筛选；可查看、复制、打印、导出、删除。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space wrap style={{ marginBottom: 12 }}>
          <Input
            placeholder="摘要 / 凭证号 / 科目 关键字"
            value={keyword}
            onChange={setKeyword}
            style={{ width: 240 }}
            allowClear
          />
          <Select
            placeholder="科目"
            value={accountFilter || undefined}
            onChange={(v) => setAccountFilter(v || '')}
            style={{ width: 200 }}
            allowClear
            showSearch
            options={accountOptions}
            filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
          />
          <DatePicker.RangePicker value={dateRange} onChange={(v) => setDateRange(v)} style={{ width: 240 }} />
          <Button type="primary" onClick={() => history.push('/bookkeeping/voucher-new')}>
            新增凭证
          </Button>
          <Button disabled={!selected.length} onClick={() => setStatus('draft', 'audited', '审核')}>
            审核
          </Button>
          <Button disabled={!selected.length} onClick={() => setStatus('audited', 'draft', '反审核')}>
            反审核
          </Button>
          <Button disabled={!selected.length} onClick={() => setStatus('audited', 'posted', '记账')}>
            记账
          </Button>
          <Button disabled={!selected.length} onClick={() => setStatus('posted', 'audited', '取消记账')}>
            取消记账
          </Button>
          <Button disabled={selected.length < 2} onClick={mergeSelected}>
            合并
          </Button>
          <Button
            onClick={() => {
              const { headers, rows } = buildVoucherEntriesCsv(vouchers as any);
              downloadCsv('凭证分录.csv', headers, rows);
            }}
          >
            导出
          </Button>
          <Tag color="arcoblue">{vouchers.length} 张</Tag>
          <Tag>借方合计 {money(totalDebit)}</Tag>
        </Space>

        <Table
          rowKey="id"
          rowSelection={{
            selectedRowKeys: selected,
            onChange: (keys) => setSelected(keys as string[]),
          }}
          pagination={{ pageSize: 20 }}
          data={vouchers}
          columns={columns}
          scroll={{ x: 1500 }}
        />
      </Card>

      <Modal
        title={viewing ? `凭证 ${viewing.number}` : ''}
        visible={!!viewing}
        footer={null}
        onCancel={() => setViewing(null)}
        style={{ width: 720 }}
      >
        {viewing && (
          <div>
            <div style={{ marginBottom: 8 }}>
              日期：{viewing.date} · 摘要：{viewing.summary}
            </div>
            <Table
              size="small"
              pagination={false}
              data={viewing.entries}
              rowKey={(r: any) => `${r.accountCode}-${r.debit}-${r.credit}`}
              columns={[
                { title: '摘要', dataIndex: 'summary' },
                { title: '科目', render: (_: any, r: any) => `${r.accountCode} ${r.accountName}` },
                { title: '借方', dataIndex: 'debit', align: 'right', render: money },
                { title: '贷方', dataIndex: 'credit', align: 'right', render: money },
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
