import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  DatePicker,
  Empty,
  Form,
  Grid,
  Input,
  InputNumber,
  Radio,
  Message,
  Modal,
  Select,
  Space,
  Statistic,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import {
  IconAttachment,
  IconDelete,
  IconDownload,
  IconPlus,
  IconPrinter,
  IconUpload,
} from '@arco-design/web-react/icon';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { setPendingImportPlan } from '@/bookkeeping/importPlanStore';
import { enterpriseApi, VoucherTemplateRow } from '@/utils/apiClient';
import { VoucherPrint, VoucherBatchPrint } from '@/components/VoucherPrint';
import {
  ATTACHMENT_BUDGET_BYTES,
  formatBytes,
  isImageAttachment,
  makeAttachment,
  readFileAsAttachment,
  totalAttachmentBytes,
} from '@/bookkeeping/attachments';
import { ImportPreviewModal } from '@/components/ImportPreview';
import { buildImportPlan, commitImportPlan, type ImportPlan } from '@/bookkeeping/importPlan';
import { buildVoucherAppendPlan, type VoucherAppendPlan } from '@/bookkeeping/kingdeeImport';
import { readTableFile } from '@/bookkeeping/readTable';
import { buildVoucherEntriesCsv, downloadCsv } from '@/bookkeeping/export';
import { parseInvoiceFile } from '@/bookkeeping/importInvoices';
import type { Invoice, Voucher, VoucherAttachment, VoucherEntry } from '@/bookkeeping/types';
import type { Cell } from '@/bookkeeping/invoiceRows';
import {
  applyVoucherEdit,
  canEditVoucher,
  removeVoucher,
  createCustomVoucher,
  createManualVoucher,
  validateCustomLines,
  formatDate,
  formatMoney,
  quickEntryLabels,
  voucherStatusText,
} from '@/bookkeeping/utils';
import type { QuickEntryType } from '@/bookkeeping/utils';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

const moneyStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

const sourceMeta: Record<Voucher['source'], { text: string; color: string }> = {
  invoice: { text: '发票生成', color: 'green' },
  manual: { text: '口头记账', color: 'purple' },
  closing: { text: '期末结转', color: 'orange' },
};

const statusColor: Record<Voucher['status'], string> = {
  draft: 'orange',
  audited: 'blue',
  posted: 'green',
};

const entryColumns: TableColumnProps<VoucherEntry>[] = [
  { title: '摘要', dataIndex: 'summary' },
  {
    title: '会计科目',
    width: 210,
    render: (_: unknown, entry: VoucherEntry) => `${entry.accountCode} ${entry.accountName}`,
  },
  {
    title: '借方',
    dataIndex: 'debit',
    align: 'right',
    width: 112,
    render: (value: number) => (
      <span style={moneyStyle}>{value ? formatMoney(value) : ''}</span>
    ),
  },
  {
    title: '贷方',
    dataIndex: 'credit',
    align: 'right',
    width: 112,
    render: (value: number) => (
      <span style={moneyStyle}>{value ? formatMoney(value) : ''}</span>
    ),
  },
];

const entryTotal = (voucher: Voucher) =>
  voucher.entries.reduce(
    (total, entry) => ({
      debit: total.debit + entry.debit,
      credit: total.credit + entry.credit,
    }),
    { debit: 0, credit: 0 },
  );

export default function LedgerPage() {
  const { enterprise, data, updateData, locked, log, accounts, setAccounts, allData, appendVouchers, period } = useEnterprise();
  const [importing, setImporting] = useState(false);
  const [printing, setPrinting] = useState<Voucher | null>(null);
  const [attaching, setAttaching] = useState<string | null>(null);
  const [appendPlan, setAppendPlan] = useState<VoucherAppendPlan | null>(null);
  const appendRef = useRef<HTMLInputElement>(null);
  const attachRef = useRef<HTMLInputElement>(null);
  const [batchPrinting, setBatchPrinting] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);

  // 支持直接链接到打印视图：?print=all 批量、?print=first 第一张、?print=<凭证id> 指定凭证
  useEffect(() => {
    const target = new URLSearchParams(window.location.search).get('print');
    if (!target) return;
    if (target === 'all') {
      setBatchPrinting(true);
      return;
    }
    const voucher =
      target === 'first' ? data.vouchers[0] : data.vouchers.find((item) => item.id === target);
    if (voucher) setPrinting(voucher);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [manualOpen, setManualOpen] = useState(false);
  const [voucherTpls, setVoucherTpls] = useState<VoucherTemplateRow[]>([]);
  const [manualTplId, setManualTplId] = useState<number | undefined>(undefined);
  const [manualType, setManualType] = useState<QuickEntryType>('salary');
  const [manualAmount, setManualAmount] = useState<number | undefined>();
  const [manualSummary, setManualSummary] = useState('');
  /** 当前期间月末，作为口头记账的默认日期 */
  const periodEndOfDate = () => {
    const [year, month] = period.key.split('-').map(Number);
    const lastDay = new Date(year, month, 0).getDate();
    return `${period.key}-${String(lastDay).padStart(2, '0')}`;
  };
  const [manualDate, setManualDate] = useState(periodEndOfDate());
  /** 记账模式：快速业务 or 自定义分录 */
  const [manualMode, setManualMode] = useState<'quick' | 'custom'>('quick');
  /** 正在编辑的凭证 */
  const [editingVoucher, setEditingVoucher] = useState<Voucher | null>(null);
  const [editForm, setEditForm] = useState<{ date: string; summary: string; lines: Array<{ accountCode: string; debit?: number; credit?: number }> }>({
    date: '',
    summary: '',
    lines: [],
  });
  /** 自定义分录行 */
  const [customLines, setCustomLines] = useState<Array<{ accountCode: string; debit?: number; credit?: number; summary?: string }>>([
    { accountCode: '', debit: undefined, credit: undefined, summary: '' },
    { accountCode: '', debit: undefined, credit: undefined, summary: '' },
  ]);
  const fileRef = useRef<HTMLInputElement>(null);

  const sortedVouchers = useMemo(
    () => [...data.vouchers].sort((left, right) => right.number.localeCompare(left.number)),
    [data.vouchers],
  );

  const stats = useMemo(() => {
    const withInvoice = data.vouchers.filter((voucher) => voucher.invoiceIds.length > 0).length;
    const totalDebit = data.vouchers.reduce(
      (total, voucher) => total + entryTotal(voucher).debit,
      0,
    );
    return {
      groups: data.vouchers.length,
      withInvoice,
      withoutInvoice: data.vouchers.length - withInvoice,
      totalDebit,
    };
  }, [data.vouchers]);

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const parsed = await parseInvoiceFile(file, enterprise.name);
      const nextPlan = buildImportPlan(file.name, parsed, data, { accounts, periodKey: period.key });
      if (nextPlan.empty) {
        Message.warning('没有新的发票：文件中的发票号都已导入过');
        return;
      }
      setPendingImportPlan(nextPlan, '/bookkeeping/ledger');
      history.push('/bookkeeping/import-preview');
      return;
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '导入失败，请检查文件格式');
    } finally {
      setImporting(false);
    }
  };

  /** 当前正在管理附件的凭证（从最新数据里取，避免用过期快照） */
  const attachVoucher = useMemo(
    () => data.vouchers.find((voucher) => voucher.id === attaching) || null,
    [data.vouchers, attaching]
  );

  const uploadAttachments = async (files: FileList | null) => {
    if (!files || !files.length || !attaching) return;
    const added: VoucherAttachment[] = [];
    const errors: string[] = [];
    for (const file of Array.from(files)) {
      try {
        added.push(makeAttachment(await readFileAsAttachment(file)));
      } catch (error) {
        errors.push(error instanceof Error ? error.message : '读取失败');
      }
    }
    if (added.length) {
      updateData((current) => ({
        ...current,
        vouchers: current.vouchers.map((voucher) =>
          voucher.id === attaching
            ? { ...voucher, attachments: [...(voucher.attachments || []), ...added] }
            : voucher
        ),
      }));
      log('上传凭证附件', `${added.length} 个文件`);
      Message.success(`已添加 ${added.length} 个附件`);
    }
    if (errors.length) Message.error(errors[0]);
  };

  const removeAttachment = (attachmentId: string) => {
    if (!attaching) return;
    updateData((current) => ({
      ...current,
      vouchers: current.vouchers.map((voucher) =>
        voucher.id === attaching
          ? { ...voucher, attachments: (voucher.attachments || []).filter((item) => item.id !== attachmentId) }
          : voucher
      ),
    }));
  };
  /** 选择 Excel 凭证文件 → 先算计划（去重、缺科目、不平校验） */
  const pickVoucherFile = async (files: FileList | null) => {
    if (!files || !files.length) return;
    try {
      const rows: Cell[][] = [];
      for (const file of Array.from(files)) {
        const table = await readTableFile(file);
        if (rows.length) rows.push(...table.slice(1));
        else rows.push(...table);
      }
      // 判重要用整个账套的凭证（当前 data 只是当前期间的切片）
      const allVouchers = (allData[enterprise.id] || { vouchers: [] }).vouchers;
      const next = buildVoucherAppendPlan(rows, { vouchers: allVouchers, accounts });
      if (next.empty) {
        Message.info(`没有可新增的凭证（${next.duplicates} 张已存在）`);
        return;
      }
      setAppendPlan(next);
    } catch (error) {
      console.error('[导入凭证] 解析失败', error);
      Message.error(error instanceof Error ? error.message : '解析失败，请检查文件格式');
    }
  };

  /** 确认导入：补科目 + 追加凭证 */
  const confirmAppend = () => {
    if (!appendPlan) return;
    if (appendPlan.unbalanced.length) {
      Message.error('存在借贷不平的凭证，请先修正源文件');
      return;
    }
    if (appendPlan.missingAccounts.length) {
      setAccounts([...accounts, ...appendPlan.missingAccounts]);
    }
    appendVouchers(appendPlan.fresh);
    log(
      '导入凭证',
      `${appendPlan.fresh.length} 张凭证、${appendPlan.lines} 条分录${
        appendPlan.missingAccounts.length ? `，补入 ${appendPlan.missingAccounts.length} 个科目` : ''
      }`
    );
    Message.success(`已导入 ${appendPlan.fresh.length} 张凭证`);
    setAppendPlan(null);
  };
  const confirmImport = () => {
    if (!plan) return;
    updateData((current) => commitImportPlan(current, plan));
    log('导入发票', `${plan.fresh.length} 张发票，生成 ${plan.vouchers.length} 张凭证`);
    const reviewHint = plan.needsReview.length ? `，${plan.needsReview.length} 张停在需确认` : '';
    Message.success(`已导入 ${plan.fresh.length} 张发票；生成 ${plan.vouchers.length} 张凭证${reviewHint}`);
    setPlan(null);
  };

  /** 当前期间月末，作为口头记账的默认日期 */
  /** 打开凭证编辑 */
  const history = useHistory();

  const openEditVoucher = (voucher: Voucher) => {
    const check = canEditVoucher(voucher, locked);
    if (!check.ok) {
      Message.warning(check.reason);
      return;
    }
    // 改为在独立页签中编辑（多页签可同时对照多张凭证）
    history.push(`/bookkeeping/voucher-new?edit=${voucher.id}`);
    return;
    setEditingVoucher(voucher);
    setEditForm({
      date: voucher.date,
      summary: voucher.summary,
      lines: voucher.entries.map((line) => ({
        accountCode: line.accountCode,
        debit: line.debit || undefined,
        credit: line.credit || undefined,
      })),
    });
  };

  /** 保存凭证修改 */
  const saveEditedVoucher = () => {
    if (!editingVoucher) return;
    try {
      const next = applyVoucherEdit(
        editingVoucher,
        {
          date: editForm.date,
          summary: editForm.summary,
          lines: editForm.lines.map((line) => ({
            accountCode: line.accountCode,
            debit: line.debit || 0,
            credit: line.credit || 0,
          })),
        },
        accounts
      );
      updateData((current) => ({
        ...current,
        vouchers: current.vouchers.map((voucher) => (voucher.id === next.id ? next : voucher)),
      }));
      log('修改凭证', editingVoucher.number + ' · ' + (editForm.summary || editingVoucher.summary));
      Message.success('已保存 ' + editingVoucher.number + ' 的修改');
      setEditingVoucher(null);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '保存失败');
    }
  };

  /** 删除凭证（发票会退回待生成） */
  const deleteVoucher = (voucher: Voucher) => {
    const check = canEditVoucher(voucher, locked);
    if (!check.ok) {
      Message.warning(check.reason);
      return;
    }
    Modal.confirm({
      title: '删除这张凭证？',
      content:
        voucher.invoiceIds.length > 0
          ? '凭证 ' + voucher.number + ' 关联了 ' + voucher.invoiceIds.length + ' 张发票，删除后发票会退回「待生成」。'
          : '凭证 ' + voucher.number + ' 将被删除，此操作不可撤销（系统已自动备份）。',
      okText: '确认删除',
      cancelText: '取消',
      okButtonProps: { status: 'danger' },
      onOk: () => {
        updateData((current) => {
          const result = removeVoucher(current.vouchers, current.invoices, voucher.id);
          return { ...current, vouchers: result.vouchers, invoices: result.invoices };
        });
        log('删除凭证', voucher.number + ' · ' + voucher.summary);
        Message.success('已删除凭证 ' + voucher.number);
      },
    });
  };

  useEffect(() => {
    enterpriseApi
      .templates()
      .then((res) => setVoucherTpls((res.items || []).filter((t) => (t.entries || []).length > 0)))
      .catch(() => undefined);
  }, []);

  const openManual = () => {
    setManualType('salary');
    setManualAmount(undefined);
    setManualSummary('');
    // 默认用当前期间的月末，而不是写死某一天
    setManualDate(periodEndOfDate());
    setManualOpen(true);
  };

  const allVouchersForManual = data.vouchers;

  const submitManual = () => {
    if (manualMode === 'custom') {
      const errors = validateCustomLines(
        customLines.map((line) => ({
          accountCode: line.accountCode,
          debit: line.debit || 0,
          credit: line.credit || 0,
          summary: line.summary,
        }))
      );
      if (errors.length) {
        Message.error(errors[0]);
        return;
      }
      try {
        const voucher = createCustomVoucher(
          {
            date: manualDate || periodEndOfDate(),
            summary: manualSummary.trim(),
            lines: customLines.map((line) => ({
              accountCode: line.accountCode,
              debit: line.debit || 0,
              credit: line.credit || 0,
              summary: line.summary,
            })),
            periodKey: period.key,
          },
          data.vouchers,
          accounts
        );
        updateData((current) => ({ ...current, vouchers: [voucher, ...current.vouchers] }));
        setManualOpen(false);
        setCustomLines([
          { accountCode: '', debit: undefined, credit: undefined, summary: '' },
          { accountCode: '', debit: undefined, credit: undefined, summary: '' },
        ]);
        Message.success('已生成凭证 ' + voucher.number + '（' + voucher.entries.length + ' 条分录）');
      } catch (error) {
        Message.error(error instanceof Error ? error.message : '生成失败');
      }
      return;
    }

    if (!manualAmount || manualAmount <= 0) {
      Message.error('请输入大于 0 的金额');
      return;
    }

    // 选了凭证模板就按模板分录生成（通用：任何重复业务都能用模板）
    const tpl = manualTplId ? voucherTpls.find((t) => t.id === manualTplId) : undefined;
    if (tpl) {
      try {
        const voucher = createCustomVoucher(
          {
            date: manualDate || periodEndOfDate(),
            summary: manualSummary.trim() || tpl.summary_template || tpl.name,
            lines: (tpl.entries || []).map((e: any) => ({
              accountCode: e.accountNumber,
              debit: Number(e.dc) === 1 ? manualAmount : 0,
              credit: Number(e.dc) === 1 ? 0 : manualAmount,
              summary: e.fabstract || manualSummary.trim() || tpl.name,
            })),
            periodKey: period.key,
          },
          data.vouchers,
          accounts
        );
        updateData((current) => ({ ...current, vouchers: [voucher, ...current.vouchers] }));
        setManualOpen(false);
        Message.success(`已按模板「${tpl.name}」生成凭证 ${voucher.number}`);
      } catch (error) {
        Message.error(error instanceof Error ? error.message : '生成失败');
      }
      return;
    }

    const voucher = createManualVoucher(
      manualType,
      manualAmount,
      manualSummary.trim(),
      manualDate || periodEndOfDate(),
      allVouchersForManual,
      { accounts, periodKey: period.key },
    );
    updateData((current) => ({ ...current, vouchers: [voucher, ...current.vouchers] }));
    setManualOpen(false);
    Message.success(`已生成凭证 ${voucher.number}：${quickEntryLabels[manualType]}`);
  };

  const columns: TableColumnProps<Voucher>[] = [
    { title: '凭证号', dataIndex: 'number', width: 148 },
    {
      title: '日期',
      dataIndex: 'date',
      width: 104,
      render: (date: string) => formatDate(date),
    },
    { title: '摘要', dataIndex: 'summary', ellipsis: true },
    {
      title: '来源',
      dataIndex: 'source',
      width: 104,
      render: (source: Voucher['source']) => (
        <Tag color={sourceMeta[source].color}>{sourceMeta[source].text}</Tag>
      ),
    },
    {
      title: '关联发票',
      width: 220,
      render: (_: unknown, voucher: Voucher) => {
        const linked = data.invoices.filter((invoice) => voucher.invoiceIds.includes(invoice.id));
        if (!linked.length) return <Text type="secondary">无票</Text>;
        return (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
            {linked.map((invoice) => (
              <Tag key={invoice.id} color="arcoblue">
                {invoice.number.slice(-8)}
              </Tag>
            ))}
          </div>
        );
      },
    },
    {
      title: '借方合计',
      align: 'right',
      width: 128,
      render: (_: unknown, voucher: Voucher) => (
        <Text bold style={moneyStyle}>
          {formatMoney(entryTotal(voucher).debit)}
        </Text>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 92,
      render: (status: Voucher['status']) => (
        <Tag color={statusColor[status]}>{voucherStatusText[status]}</Tag>
      ),
    },
    {
      title: '附件',
      width: 96,
      render: (_: unknown, voucher: Voucher) => {
        const count = (voucher.attachments || []).length;
        return (
          <Button
            size="mini"
            type={count ? 'secondary' : 'text'}
            icon={<IconAttachment />}
            onClick={() => setAttaching(voucher.id)}
          >
            {count ? `${count} 张` : '添加'}
          </Button>
        );
      },
    },
    {
      title: '操作',
      width: 150,
      fixed: 'right' as const,
      render: (_: unknown, voucher: Voucher) => {
        const check = canEditVoucher(voucher, locked);
        return (
          <Space size={2}>
            <Button size="mini" type="text" onClick={() => openEditVoucher(voucher)} disabled={!check.ok}>
              查看/改
            </Button>
            <Button size="mini" type="text" status="danger" onClick={() => deleteVoucher(voucher)} disabled={!check.ok}>
              删除
            </Button>
          </Space>
        );
      },
    },
  ];

  return (
    <>
      <Card>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 24,
          }}
        >
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              财务台账
            </Title>
            {locked && (
              <Tag color="orange" style={{ marginLeft: 10 }}>本期已结账锁定</Tag>
            )}
            <Text type="secondary">
              一张记账凭证加上它关联的发票为一组；无票业务（工资、手续费）只有记账凭证
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period} · {enterprise.standard}
              </Text>
            </div>
          </div>
          <Space>
            <input
              ref={fileRef}
              data-role="invoice-import"
              type="file"
              accept=".xlsx,.csv"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = '';
              }}
            />
            <Button
              icon={<IconDownload />}
              onClick={() => {
                const { headers, rows } = buildVoucherEntriesCsv(data.vouchers);
                if (!rows.length) {
                  Message.info('本月还没有凭证可以导出');
                  return;
                }
                downloadCsv(`台账-${enterprise.shortName}-${enterprise.period}.csv`, headers, rows);
                Message.success(`已导出 ${data.vouchers.length} 张凭证的分录明细`);
              }}
            >
              导出台账
            </Button>
            <Button
              icon={<IconPrinter />}
              onClick={() => {
                if (!sortedVouchers.length) {
                  Message.info('本期还没有凭证');
                  return;
                }
                setBatchPrinting(true);
              }}
            >
              批量打印
            </Button>
            <Button icon={<IconPlus />} onClick={openManual} disabled={locked}>
              口头记账
            </Button>
            <Button
              disabled={locked}
              onClick={() => {
                setManualMode('quick');
                setManualTplId(undefined);
                setManualAmount(undefined);
                setManualSummary('');
                setManualDate(periodEndOfDate());
                setManualOpen(true);
              }}
            >
              从模板生成
            </Button>
            <input
              ref={appendRef}
              data-role="voucher-import"
              type="file"
              accept=".xlsx,.csv"
              multiple
              style={{ display: 'none' }}
              onChange={(event) => {
                void pickVoucherFile(event.target.files);
                event.target.value = '';
              }}
            />
            <Button icon={<IconUpload />} disabled={locked} onClick={() => appendRef.current?.click()}>
              导入凭证
            </Button>
            <Button
              type="primary"
              icon={<IconUpload />}
              loading={importing}
              disabled={locked}
              onClick={() => fileRef.current?.click()}
            >
              导入发票
            </Button>
          </Space>
        </div>
      </Card>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={6}>
          <Card>
            <Statistic title="凭证组数" value={stats.groups} suffix="组" />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic title="有票组" value={stats.withInvoice} suffix="组" />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic title="无票组" value={stats.withoutInvoice} suffix="组" />
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Statistic title="借方合计" value={formatMoney(stats.totalDebit)} prefix="¥" />
          </Card>
        </Col>
      </Row>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="id"
          columns={columns}
          data={sortedVouchers}
          pagination={false}
          expandedRowRender={(voucher: Voucher) => {
            const linked = data.invoices.filter((invoice) =>
              voucher.invoiceIds.includes(invoice.id),
            );
            const totals = entryTotal(voucher);
            return (
              <div style={{ padding: '4px 8px 12px' }}>
                <Row gutter={20}>
                  <Col span={15}>
                    <div style={{ marginBottom: 8, display: 'flex', alignItems: 'center', gap: 12 }}>
                      <Text bold>凭证分录</Text>
                      <Text type="secondary" style={{ fontSize: 12 }}>
                        归组规则：{voucher.templateName}
                      </Text>
                      <Button
                        size="mini"
                        icon={<IconPrinter />}
                        style={{ marginLeft: 'auto' }}
                        onClick={() => setPrinting(voucher)}
                      >
                        打印凭证
                      </Button>
                    </div>
                    <Table
                      rowKey="id"
                      size="small"
                      pagination={false}
                      data={voucher.entries}
                      columns={entryColumns}
                      summary={() => (
                        <Table.Summary>
                          <Table.Summary.Row>
                            <Table.Summary.Cell colSpan={2} style={{ fontWeight: 600 }}>
                              合计
                            </Table.Summary.Cell>
                            <Table.Summary.Cell
                              style={{
                                textAlign: 'right',
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMoney(totals.debit)}
                            </Table.Summary.Cell>
                            <Table.Summary.Cell
                              style={{
                                textAlign: 'right',
                                fontWeight: 600,
                                fontVariantNumeric: 'tabular-nums',
                              }}
                            >
                              {formatMoney(totals.credit)}
                            </Table.Summary.Cell>
                          </Table.Summary.Row>
                        </Table.Summary>
                      )}
                    />
                  </Col>
                  <Col span={9}>
                    <div style={{ marginBottom: 8 }}>
                      <Text bold>关联原始发票</Text>
                      <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                        {linked.length ? `${linked.length} 张` : '无票业务'}
                      </Text>
                    </div>
                    {linked.length ? (
                      linked.map((invoice: Invoice) => (
                        <div
                          key={invoice.id}
                          style={{
                            border: '1px solid var(--color-border-2)',
                            borderRadius: 6,
                            padding: '10px 12px',
                            marginBottom: 8,
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 12,
                            }}
                          >
                            <Text bold ellipsis>
                              {invoice.counterparty}
                            </Text>
                            <Text bold style={moneyStyle}>
                              {formatMoney(invoice.total)}
                            </Text>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              gap: 8,
                              marginTop: 6,
                            }}
                          >
                            <Text type="secondary" style={{ fontSize: 12, ...moneyStyle }}>
                              {invoice.number}
                            </Text>
                            <Tag color={invoice.direction === 'output' ? 'green' : 'blue'}>
                              {invoice.direction === 'output' ? '销项' : '进项'}
                            </Tag>
                          </div>
                        </div>
                      ))
                    ) : (
                      <Empty description="无票业务，只有记账凭证" style={{ marginTop: 24 }} />
                    )}
                  </Col>
                </Row>
              </div>
            );
          }}
        />
      </Card>


      <Modal
        visible={Boolean(editingVoucher)}
        title={editingVoucher ? `修改凭证 ${editingVoucher.number}` : '修改凭证'}
        onCancel={() => setEditingVoucher(null)}
        onOk={saveEditedVoucher}
        okText="保存修改"
        cancelText="取消"
        style={{ width: 720 }}
      >
        {editingVoucher && (
          <Form layout="vertical">
            <div style={{ display: 'flex', gap: 12 }}>
              <Form.Item label="凭证日期" style={{ flex: 1 }} required>
                <DatePicker
                  value={editForm.date}
                  onChange={(value) => setEditForm({ ...editForm, date: value })}
                  style={{ width: '100%' }}
                />
              </Form.Item>
              <Form.Item label="摘要" style={{ flex: 2 }}>
                <Input
                  value={editForm.summary}
                  onChange={(value) => setEditForm({ ...editForm, summary: value })}
                  maxLength={60}
                />
              </Form.Item>
            </div>

            <Text type="secondary" style={{ fontSize: 12 }}>
              凭证号 {editingVoucher.number} 不变；改的是日期、摘要与分录金额。
            </Text>

            <div style={{ marginTop: 10 }}>
              {editForm.lines.map((line, index) => (
                <div key={index} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                  <Select
                    showSearch
                    style={{ flex: 1 }}
                    placeholder="选择科目"
                    value={line.accountCode || undefined}
                    onChange={(value) => {
                      const lines = [...editForm.lines];
                      lines[index] = { ...lines[index], accountCode: String(value ?? '') };
                      setEditForm({ ...editForm, lines });
                    }}
                    filterOption={(input, option) =>
                      String(option?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                  >
                    {accounts.map((account) => (
                      <Select.Option key={account.code} value={account.code}>
                        {account.code} {account.name}
                      </Select.Option>
                    ))}
                  </Select>
                  <InputNumber
                    style={{ width: 140 }}
                    placeholder="借方"
                    precision={2}
                    min={0}
                    value={line.debit}
                    onChange={(value) => {
                      const lines = [...editForm.lines];
                      lines[index] = { ...lines[index], debit: value, credit: undefined };
                      setEditForm({ ...editForm, lines });
                    }}
                  />
                  <InputNumber
                    style={{ width: 140 }}
                    placeholder="贷方"
                    precision={2}
                    min={0}
                    value={line.credit}
                    onChange={(value) => {
                      const lines = [...editForm.lines];
                      lines[index] = { ...lines[index], credit: value, debit: undefined };
                      setEditForm({ ...editForm, lines });
                    }}
                  />
                  <Button
                    size="mini"
                    status="danger"
                    disabled={editForm.lines.length <= 2}
                    onClick={() =>
                      setEditForm({ ...editForm, lines: editForm.lines.filter((_, i) => i !== index) })
                    }
                  >
                    删
                  </Button>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <Button
                  size="mini"
                  icon={<IconPlus />}
                  onClick={() =>
                    setEditForm({
                      ...editForm,
                      lines: [...editForm.lines, { accountCode: '', debit: undefined, credit: undefined }],
                    })
                  }
                >
                  加一行
                </Button>
                {(() => {
                  const debit =
                    Math.round(editForm.lines.reduce((sum, line) => sum + (line.debit || 0), 0) * 100) / 100;
                  const credit =
                    Math.round(editForm.lines.reduce((sum, line) => sum + (line.credit || 0), 0) * 100) / 100;
                  const diff = Math.round((debit - credit) * 100) / 100;
                  return (
                    <Text style={{ fontSize: 12 }}>
                      借方 {formatMoney(debit)} / 贷方 {formatMoney(credit)}
                      {Math.abs(diff) < 0.005 ? (
                        <Tag color="green" style={{ marginLeft: 8 }}>平</Tag>
                      ) : (
                        <Tag color="red" style={{ marginLeft: 8 }}>差 {formatMoney(diff)}</Tag>
                      )}
                    </Text>
                  );
                })()}
              </div>
            </div>
          </Form>
        )}
      </Modal>

      <Modal
        title="口头记账"
        visible={manualOpen}
        onCancel={() => setManualOpen(false)}
        onOk={submitManual}
        okText="生成凭证"
        cancelText="取消"
        style={{ width: 480 }}
      >
        <Form layout="vertical">
          <Form.Item label="记账方式">
            <Radio.Group
              type="button"
              value={manualMode}
              onChange={(value) => setManualMode(value as 'quick' | 'custom')}
            >
              <Radio value="quick">快捷业务</Radio>
              <Radio value="custom">自定义分录</Radio>
            </Radio.Group>
          </Form.Item>

          {manualMode === 'custom' && (
            <>
              <div style={{ marginBottom: 8 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  一行一个科目，借方或贷方只填一边；借贷必须相等。科目可以输入编码或名称搜索。
                </Text>
              </div>
              {customLines.map((line, index) => (
                <div key={index} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
                  <Select
                    showSearch
                    style={{ flex: 1 }}
                    placeholder="选择科目"
                    value={line.accountCode || undefined}
                    onChange={(value) => {
                      const next = [...customLines];
                      next[index] = { ...next[index], accountCode: String(value ?? '') };
                      setCustomLines(next);
                    }}
                    filterOption={(input, option) =>
                      String(option?.props?.children ?? '').toLowerCase().includes(input.toLowerCase())
                    }
                  >
                    {accounts.map((account) => (
                      <Select.Option key={account.code} value={account.code}>
                        {account.code} {account.name}
                      </Select.Option>
                    ))}
                  </Select>
                  <InputNumber
                    style={{ width: 130 }}
                    placeholder="借方"
                    precision={2}
                    min={0}
                    value={line.debit}
                    onChange={(value) => {
                      const next = [...customLines];
                      next[index] = { ...next[index], debit: value, credit: undefined };
                      setCustomLines(next);
                    }}
                  />
                  <InputNumber
                    style={{ width: 130 }}
                    placeholder="贷方"
                    precision={2}
                    min={0}
                    value={line.credit}
                    onChange={(value) => {
                      const next = [...customLines];
                      next[index] = { ...next[index], credit: value, debit: undefined };
                      setCustomLines(next);
                    }}
                  />
                  <Button
                    size="mini"
                    status="danger"
                    onClick={() => setCustomLines(customLines.filter((_, i) => i !== index))}
                    disabled={customLines.length <= 2}
                  >
                    删
                  </Button>
                </div>
              ))}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
                <Button
                  size="mini"
                  icon={<IconPlus />}
                  onClick={() =>
                    setCustomLines([
                      ...customLines,
                      { accountCode: '', debit: undefined, credit: undefined, summary: '' },
                    ])
                  }
                >
                  加一行
                </Button>
                {(() => {
                  const debit = Math.round(
                    customLines.reduce((sum, line) => sum + (line.debit || 0), 0) * 100
                  ) / 100;
                  const credit = Math.round(
                    customLines.reduce((sum, line) => sum + (line.credit || 0), 0) * 100
                  ) / 100;
                  const diff = Math.round((debit - credit) * 100) / 100;
                  return (
                    <Text style={{ fontSize: 12 }}>
                      借方 {formatMoney(debit)} / 贷方 {formatMoney(credit)}
                      {Math.abs(diff) < 0.005 ? (
                        <Tag color="green" style={{ marginLeft: 8 }}>平</Tag>
                      ) : (
                        <Tag color="red" style={{ marginLeft: 8 }}>差 {formatMoney(diff)}</Tag>
                      )}
                    </Text>
                  );
                })()}
              </div>
            </>
          )}

          {manualMode === 'quick' && (
            <>
              <Form.Item label="凭证模板（选它就直接按模板出分录）">
                <Select
                  allowClear
                  placeholder="选择模板后按模板分录生成"
                  value={manualTplId}
                  onChange={(v) => setManualTplId(v as number)}
                  showSearch
                >
                  {voucherTpls.map((t) => (
                    <Select.Option key={t.id} value={t.id}>
                      {t.category ? `${t.category} · ${t.name}` : t.name}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              <Form.Item label="业务类型">
                <Select
                  value={manualType}
                  onChange={(value) => setManualType(value as QuickEntryType)}
                >
                  {(Object.keys(quickEntryLabels) as QuickEntryType[]).map((key) => (
                    <Select.Option key={key} value={key}>
                      {quickEntryLabels[key]}
                    </Select.Option>
                  ))}
                </Select>
              </Form.Item>
              <Form.Item label="金额（元）" required>
                <InputNumber
                  value={manualAmount}
                  onChange={setManualAmount}
                  placeholder="0.00"
                  precision={2}
                  min={0}
                  style={{ width: '100%' }}
                />
              </Form.Item>
            </>
          )}
          <Form.Item label="摘要">
            <Input
              value={manualSummary}
              onChange={setManualSummary}
              maxLength={60}
              placeholder={`例如：${quickEntryLabels[manualType]}`}
            />
          </Form.Item>
          <Form.Item label="凭证日期" required>
            <DatePicker
              value={manualDate}
              onChange={(value) => setManualDate(value)}
              style={{ width: '100%' }}
            />
          </Form.Item>
        </Form>
      </Modal>

      {printing && (
        <VoucherPrint
          voucher={printing}
          enterprise={enterprise}
          onClose={() => setPrinting(null)}
        />
      )}

      {batchPrinting && (
        <VoucherBatchPrint
          vouchers={[...sortedVouchers].reverse()}
          enterprise={enterprise}
          onClose={() => setBatchPrinting(false)}
        />
      )}

      <Modal
        visible={Boolean(attaching)}
        title={`凭证附件 · ${attachVoucher ? attachVoucher.number : ''}`}
        onCancel={() => setAttaching(null)}
        footer={null}
        style={{ width: 760 }}
      >
        <input
          ref={attachRef}
          type="file"
          accept="image/*,.pdf"
          multiple
          style={{ display: 'none' }}
          onChange={(event) => {
            void uploadAttachments(event.target.files);
            event.target.value = '';
          }}
        />
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
          <Button type="primary" icon={<IconUpload />} onClick={() => attachRef.current?.click()}>
            上传原始凭证
          </Button>
          <Text type="secondary" style={{ fontSize: 12 }}>
            支持图片与 PDF，单个不超过 3MB。账套附件合计 {formatBytes(totalAttachmentBytes(data.vouchers))}
            {totalAttachmentBytes(data.vouchers) > ATTACHMENT_BUDGET_BYTES ? '（已偏大，建议压缩）' : ''}
          </Text>
        </div>

        {!attachVoucher || !(attachVoucher.attachments || []).length ? (
          <Text type="secondary">还没有附件。把发票、银行回单、合同的照片或扫描件传进来，做账留痕更清楚。</Text>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {(attachVoucher.attachments || []).map((attachment) => (
              <div
                key={attachment.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  border: '1px solid var(--color-border-2)',
                  borderRadius: 4,
                  padding: 8,
                }}
              >
                {isImageAttachment(attachment) ? (
                  <img
                    src={attachment.dataUrl}
                    alt={attachment.name}
                    style={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 4 }}
                  />
                ) : (
                  <div
                    style={{
                      width: 56,
                      height: 56,
                      borderRadius: 4,
                      background: 'var(--color-fill-2)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      color: 'var(--color-text-3)',
                    }}
                  >
                    PDF
                  </div>
                )}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {attachment.name}
                  </div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {formatBytes(attachment.size)} · {new Date(attachment.uploadedAt).toLocaleString('zh-CN')}
                  </Text>
                </div>
                <a href={attachment.dataUrl} target="_blank" rel="noreferrer">
                  <Button size="mini">查看</Button>
                </a>
                <Button
                  size="mini"
                  status="danger"
                  icon={<IconDelete />}
                  onClick={() => removeAttachment(attachment.id)}
                />
              </div>
            ))}
          </div>
        )}
      </Modal>
      <Modal
        visible={Boolean(appendPlan)}
        title="导入凭证预览"
        onCancel={() => setAppendPlan(null)}
        onOk={confirmAppend}
        okText={appendPlan ? `确认导入 ${appendPlan.fresh.length} 张` : '确认导入'}
        cancelText="取消"
        okButtonProps={{ disabled: Boolean(appendPlan && appendPlan.unbalanced.length) }}
        style={{ width: 720 }}
      >
        {appendPlan && (
          <>
            <Table
              rowKey="label"
              pagination={false}
              size="small"
              data={[
                { label: '可新增凭证', value: `${appendPlan.fresh.length} 张` },
                { label: '分录条数', value: `${appendPlan.lines} 条` },
                { label: '涉及期间', value: appendPlan.periods.join('、') || '—' },
                { label: '重复跳过', value: `${appendPlan.duplicates} 张` },
                {
                  label: '补入科目',
                  value: appendPlan.missingAccounts.length
                    ? `${appendPlan.missingAccounts.length} 个：${appendPlan.missingAccounts
                        .slice(0, 6)
                        .map((item) => item.code)
                        .join('、')}`
                    : '无',
                },
                {
                  label: '数据校验',
                  value: appendPlan.unbalanced.length
                    ? `❌ ${appendPlan.unbalanced.length} 张借贷不平`
                    : '✅ 凭证借贷平衡',
                },
              ]}
              columns={[
                { title: '项目', dataIndex: 'label', width: 120 },
                { title: '结果', dataIndex: 'value' },
              ]}
            />
            {appendPlan.issues.length > 0 && (
              <Alert
                style={{ marginTop: 12 }}
                type={appendPlan.unbalanced.length ? 'error' : 'info'}
                content={
                  <div>
                    {appendPlan.issues.map((issue) => (
                      <div key={issue}>· {issue}</div>
                    ))}
                  </div>
                }
              />
            )}
            <div style={{ marginTop: 12 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                凭证会追加到当前账套「{enterprise.name}」，按凭证号去重，不会覆盖已有凭证。
              </Text>
            </div>
          </>
        )}
      </Modal>
      <ImportPreviewModal plan={plan} onConfirm={confirmImport} onCancel={() => setPlan(null)} />
    </>
  );
}
