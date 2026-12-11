import React, { useMemo, useState } from 'react';
import {
  Button,
  Card,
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
import { formatDate, formatMoney, removeVoucher, voucherStatusText } from '@/bookkeeping/utils';
import { buildVoucherEntriesCsv, downloadCsv } from '@/bookkeeping/export';
import { enterpriseApi } from '@/utils/apiClient';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

interface Row {
  key: string;
  voucher: any;
  entry: any;
  first: boolean;
  span: number;
}

/** 查凭证：照金蝶「查凭证」版式复刻
 *  列：日期 | 凭证字号 | 附单据 | 摘要 | 科目 | 借方金额 | 贷方金额 | 制单人 | 审核人 | 操作
 */
export default function VoucherListPage() {
  const { data, period, updateData, log } = useEnterprise() as any;
  const history = useHistory();
  const [keyword, setKeyword] = useState('');
  const [accountFilter, setAccountFilter] = useState('');
  const [range, setRange] = useState<any>(undefined);
  const [selected, setSelected] = useState<string[]>([]);
  const [viewing, setViewing] = useState<any>(null);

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
        if (accountFilter && !(v.entries || []).some((e: any) => String(e.accountCode).startsWith(accountFilter))) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)) || String(a.number).localeCompare(String(b.number)));
  }, [data, periodKey, rangeBounds, keyword, accountFilter]);

  /** 金蝶是「一行一条分录」，日期/凭证字号/附单据/制单人/审核人按凭证合并单元格 */
  const rows: Row[] = useMemo(() => {
    const out: Row[] = [];
    vouchers.forEach((v: any) => {
      const entries = v.entries?.length ? v.entries : [{ summary: v.summary, accountCode: '', accountName: '', debit: 0, credit: 0 }];
      entries.forEach((entry: any, index: number) => {
        out.push({
          key: `${v.id}-${index}`,
          voucher: v,
          entry,
          first: index === 0,
          span: entries.length,
        });
      });
    });
    return out;
  }, [vouchers]);

  const totalDebit = rows.reduce((s, r) => s + (Number(r.entry.debit) || 0), 0);
  const totalCredit = rows.reduce((s, r) => s + (Number(r.entry.credit) || 0), 0);

  const selectedVouchers = () => (data?.vouchers || []).filter((v: any) => selected.includes(v.id));

  const setStatus = (from: string, to: string, label: string) => {
    const ids = new Set(selected);
    if (!ids.size) {
      Message.info('请先勾选凭证');
      return;
    }
    const targets = (data?.vouchers || []).filter((v: any) => ids.has(v.id) && v.status === from);
    if (!targets.length) {
      Message.warning('所选凭证状态不符，无法' + label);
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

  const buildNumber = async (word = '记') => {
    const tag = periodKey.replace('-', '');
    try {
      const res: any = await enterpriseApi.nextVoucherNumber(periodKey, word);
      return `${word}-${tag}-${String(res.next).padStart(3, '0')}`;
    } catch {
      return `${word}-${tag}-${String((data?.vouchers || []).length + 1).padStart(3, '0')}`;
    }
  };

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
        { id: `v-${Date.now()}`, number, date: v.date, summary: `冲销 ${v.number}`, status: 'draft', source: 'manual', entries },
        ...current.vouchers,
      ],
    }));
    log?.('冲销凭证', `${v.number} → ${number}`);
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
    const word = String(picked[0].number || '记').split('-')[0];
    const number = await buildNumber(word);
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
        ...current.vouchers.filter((v: any) => !selected.includes(v.id)),
      ],
    }));
    log?.('合并凭证', `${picked.length} 张 → ${number}`);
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

  const statusTag = (v: any) => {
    const map: Record<string, string> = { draft: 'orange', audited: 'blue', posted: 'green' };
    return <Tag color={map[v.status] || 'gray'}>{(voucherStatusText as any)[v.status] || v.status}</Tag>;
  };

  const columns: any[] = [
    {
      title: '日期',
      width: 100,
      align: 'center',
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => formatDate(r.voucher.date),
    },
    {
      title: '凭证字号',
      width: 150,
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => (
        <a onClick={() => setViewing(r.voucher)}>{r.voucher.number}</a>
      ),
    },
    {
      title: '附单据',
      width: 80,
      align: 'center',
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => r.voucher.attachCount ?? (r.voucher.attachments?.length || 0),
    },
    { title: '摘要', dataIndex: ['entry', 'summary'], ellipsis: true },
    {
      title: '科目',
      width: 260,
      render: (_: any, r: Row) => `${r.entry.accountCode || ''} ${r.entry.accountName || ''}`.trim(),
    },
    {
      title: '借方金额',
      width: 130,
      align: 'right',
      render: (_: any, r: Row) => money(Number(r.entry.debit) || 0),
    },
    {
      title: '贷方金额',
      width: 130,
      align: 'right',
      render: (_: any, r: Row) => money(Number(r.entry.credit) || 0),
    },
    {
      title: '制单人',
      width: 90,
      align: 'center',
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => r.voucher.createdBy || '-',
    },
    {
      title: '审核人',
      width: 100,
      align: 'center',
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => (r.voucher.status === 'draft' ? '-' : statusTag(r.voucher)),
    },
    {
      title: '操作',
      width: 150,
      onCell: (r: Row) => ({ rowSpan: r.first ? r.span : 0 }),
      render: (_: any, r: Row) => (
        <Space size={6}>
          <a onClick={() => setViewing(r.voucher)}>查看</a>
          <a onClick={() => writeOff(r.voucher)}>冲销</a>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 12 }}>
      <Typography.Title heading={6} style={{ marginTop: 0 }}>
        查凭证
      </Typography.Title>

      <Card bodyStyle={{ padding: '10px 12px' }}>
        <Space wrap size={8}>
          <span style={{ color: '#4e5969' }}>期间</span>
          <DatePicker.RangePicker value={range} onChange={setRange} style={{ width: 240 }} />
          <Input
            placeholder="快捷查询：摘要 / 凭证号 / 科目"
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
            options={accountOptionsFrom(data)}
            filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
          />
          <Select value="all" style={{ width: 120 }} options={[{ label: 'AI生成：全部', value: 'all' }]} />
          <Button
            onClick={() => {
              setKeyword('');
              setAccountFilter('');
              setRange(undefined);
            }}
          >
            刷新
          </Button>

          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
            <Button type="primary" onClick={() => history.push('/bookkeeping/voucher-new')}>
              新增
            </Button>
            <Button onClick={copySelected}>复制</Button>
            <Button
              onClick={() => {
                if (!selected.length) {
                  Message.info('请先勾选要打印的凭证');
                  return;
                }
                window.print();
              }}
            >
              打印
            </Button>
            <Button
              onClick={() => {
                const { headers, rows: csvRows } = buildVoucherEntriesCsv(vouchers as any);
                downloadCsv(`凭证-${periodKey}.csv`, headers, csvRows);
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
              <Button>审核 ▾</Button>
            </Dropdown>
            <Dropdown
              droplist={
                <Menu
                  onClickMenuItem={(key) => {
                    if (key === 'merge') mergeSelected();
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
                  <Menu.Item key="delete">删除凭证</Menu.Item>
                </Menu>
              }
            >
              <Button>更多 ▾</Button>
            </Dropdown>
            <Button onClick={() => history.push('/bookkeeping/recycle')}>回收站</Button>
          </div>
        </Space>
      </Card>

      <Card style={{ marginTop: 8 }} bodyStyle={{ padding: 0 }}>
        <Table
          rowKey="key"
          size="small"
          border
          pagination={{ pageSize: 30, showTotal: true }}
          data={rows}
          columns={columns}
          rowSelection={{
            selectedRowKeys: rows.filter((r) => selected.includes(String(r.voucher.id))).map((r) => r.key),
            onChange: (keys) =>
              setSelected(
                Array.from(new Set(rows.filter((r) => keys.includes(r.key)).map((r) => String(r.voucher.id))))
              ),
          }}
          scroll={{ x: 1450 }}
          summary={() => (
            <Table.Summary>
              <Table.Summary.Row>
                <Table.Summary.Cell colSpan={5}>
                  合计：{vouchers.length} 张 / {rows.length} 条分录
                </Table.Summary.Cell>
                <Table.Summary.Cell>
                  {money(totalDebit)}
                </Table.Summary.Cell>
                <Table.Summary.Cell>
                  {money(totalCredit)}
                </Table.Summary.Cell>
                <Table.Summary.Cell colSpan={3} />
              </Table.Summary.Row>
            </Table.Summary>
          )}
        />
      </Card>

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
              日期：{viewing.date} · 摘要：{viewing.summary} · 状态：{statusTag(viewing)}
            </div>
            <Table
              size="small"
              pagination={false}
              data={viewing.entries}
              rowKey={(r: any) => `${r.accountCode}-${r.debit}-${r.credit}`}
              columns={[
                { title: '摘要', dataIndex: 'summary' },
                { title: '科目', render: (_: any, r: any) => `${r.accountCode} ${r.accountName}` },
                { title: '借方', dataIndex: 'debit', align: 'right', render: (v: number) => money(v) },
                { title: '贷方', dataIndex: 'credit', align: 'right', render: (v: number) => money(v) },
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

function accountOptionsFrom(data: any) {
  const map = new Map<string, { label: string; value: string }>();
  (data?.vouchers || []).forEach((v: any) =>
    (v.entries || []).forEach((e: any) => {
      if (e.accountCode && !map.has(e.accountCode)) {
        map.set(e.accountCode, { label: `${e.accountCode} ${e.accountName}`, value: e.accountCode });
      }
    })
  );
  return Array.from(map.values());
}
