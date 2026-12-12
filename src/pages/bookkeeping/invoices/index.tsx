import React, { useMemo, useRef, useState } from 'react';
import {
  Button,
  Card,
  Empty,
  Image,
  Input,
  Message,
  Modal,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from '@arco-design/web-react';
import type { TableColumnProps } from '@arco-design/web-react';
import { IconDelete, IconSearch, IconUpload } from '@arco-design/web-react/icon';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { setPendingImportPlan } from '@/bookkeeping/importPlanStore';
import { parseInvoiceFile } from '@/bookkeeping/importInvoices';
import { ATTACHMENT_BUDGET_BYTES, formatBytes, isImageAttachment, readFileAsAttachment, totalAttachmentBytes } from '@/bookkeeping/attachments';
import {
  addPendingDocuments,
  linkPendingDocument,
  removePendingDocument,
  totalPendingBytes,
  type PendingDocument,
} from '@/bookkeeping/pendings';
import { buildImportPlan, commitImportPlan, type ImportPlan } from '@/bookkeeping/importPlan';
import { ImportPreviewModal } from '@/components/ImportPreview';
import type { Invoice, InvoiceLine } from '@/bookkeeping/types';
import {
  formatDate,
  formatMoney,
  formatTaxRate,
  invoiceStatusText,
} from '@/bookkeeping/utils';

const { Title, Text } = Typography;

const moneyStyle: React.CSSProperties = { fontVariantNumeric: 'tabular-nums' };

type InvoiceTab = 'all' | 'output' | 'input' | 'expense' | 'review';

const statusColor: Record<Invoice['status'], string> = {
  pending: 'gray',
  needs_review: 'orange',
  generated: 'green',
};

/** 未命中模板的发票（模板名以“待确认”开头）同样属于需要人工确认的范围 */
const isNeedsReview = (invoice: Invoice) =>
  invoice.status === 'needs_review' || invoice.templateName.startsWith('待确认');

const lineColumns: TableColumnProps<InvoiceLine>[] = [
  { title: '明细项目', dataIndex: 'description' },
  {
    title: '金额',
    dataIndex: 'amount',
    align: 'right',
    width: 150,
    render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
  },
  {
    title: '税额',
    dataIndex: 'tax',
    align: 'right',
    width: 130,
    render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
  },
  {
    title: '税率',
    dataIndex: 'taxRate',
    align: 'right',
    width: 90,
    render: (value: number) => formatTaxRate(value),
  },
  {
    title: '价税合计',
    dataIndex: 'total',
    align: 'right',
    width: 150,
    render: (value: number) => (
      <Text bold style={moneyStyle}>
        {formatMoney(value)}
      </Text>
    ),
  },
];

export default function InvoicesPage() {
  const history = useHistory();
  const { enterprise, data, updateData, locked, accounts, period, log } = useEnterprise();
  const [tab, setTab] = useState<InvoiceTab>('all');
  const [keyword, setKeyword] = useState('');
  const [importing, setImporting] = useState(false);
  const [plan, setPlan] = useState<ImportPlan | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const counts = useMemo(
    () => ({
      all: data.invoices.length,
      output: data.invoices.filter((invoice) => invoice.direction === 'output').length,
      input: data.invoices.filter((invoice) => invoice.direction === 'input').length,
      expense: data.invoices.filter((invoice) => invoice.direction === 'input' && /费用/.test(invoice.templateName)).length,
      review: data.invoices.filter(isNeedsReview).length,
    }),
    [data.invoices],
  );

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return [...data.invoices]
      .filter((invoice) => {
        if (tab === 'output' && invoice.direction !== 'output') return false;
        if (tab === 'input' && invoice.direction !== 'input') return false;
        if (tab === 'review' && !isNeedsReview(invoice)) return false;
        if (!query) return true;
        return [invoice.number, invoice.counterparty, invoice.templateName].some((field) =>
          field.toLowerCase().includes(query),
        );
      })
      .sort((left, right) => right.date.localeCompare(left.date) || right.number.localeCompare(left.number));
  }, [data.invoices, keyword, tab]);

  const filteredTotal = useMemo(
    () => filtered.reduce((total, invoice) => total + invoice.total, 0),
    [filtered],
  );

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const parsed = await parseInvoiceFile(file, enterprise.name);
      const nextPlan = buildImportPlan(file.name, parsed, data, { accounts, periodKey: period.key });
      if (nextPlan.empty) {
        Message.warning('没有新的发票：文件中的发票号都已导入过');
        return;
      }
      // 先预览，确认后才落库
      setPendingImportPlan(nextPlan, '/bookkeeping/invoices');
      history.push('/bookkeeping/import-preview');
      return;
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '导入失败，请检查文件格式');
    } finally {
      setImporting(false);
    }
  };

  const confirmImport = () => {
    if (!plan) return;
    updateData((current) => commitImportPlan(current, plan));
    const reviewHint = plan.needsReview.length ? `，${plan.needsReview.length} 张停在需确认` : '';
    Message.success(
      `已导入 ${plan.fresh.length} 张发票，生成 ${plan.vouchers.length} 张凭证${reviewHint}`
    );
    setPlan(null);
  };

  const columns: TableColumnProps<Invoice>[] = [
    {
      title: '发票号 / 对方单位',
      dataIndex: 'number',
      width: 310,
      render: (_: unknown, invoice: Invoice) => (
        <div>
          <Text bold style={{ fontVariantNumeric: 'tabular-nums' }}>
            {invoice.number}
          </Text>
          <div style={{ marginTop: 2 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {invoice.counterparty}
            </Text>
          </div>
        </div>
      ),
    },
    {
      title: '方向',
      dataIndex: 'direction',
      width: 84,
      render: (direction: Invoice['direction']) => (
        <Tag color={direction === 'output' ? 'green' : 'blue'}>
          {direction === 'output' ? '销项' : '进项'}
        </Tag>
      ),
    },
    {
      title: '开票日期',
      dataIndex: 'date',
      width: 108,
      render: (date: string) => formatDate(date),
    },
    {
      title: '不含税金额',
      dataIndex: 'amount',
      align: 'right',
      width: 136,
      render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
    },
    {
      title: '税额',
      dataIndex: 'tax',
      align: 'right',
      width: 118,
      render: (value: number) => <span style={moneyStyle}>{formatMoney(value)}</span>,
    },
    {
      title: '价税合计',
      dataIndex: 'total',
      align: 'right',
      width: 140,
      render: (value: number) => (
        <Text bold style={moneyStyle}>
          {formatMoney(value)}
        </Text>
      ),
    },
    {
      title: '归组规则',
      dataIndex: 'templateName',
      render: (name: string) =>
        name.startsWith('待确认') ? <Text type="warning">{name}</Text> : <Text>{name}</Text>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 96,
      render: (status: Invoice['status']) => (
        <Tag color={statusColor[status]}>{invoiceStatusText[status]}</Tag>
      ),
    },
  ];

  const pendingRef = useRef<HTMLInputElement>(null);
  const [linking, setLinking] = useState<PendingDocument | null>(null);
  const [linkVoucherId, setLinkVoucherId] = useState<string>('');

  const pendings = data.pendings ?? [];
  const pendingBytes = totalPendingBytes(pendings);

  /** 上传票据影像（先收票后做账） */
  const uploadPendings = async (files: FileList | null) => {
    if (!files || !files.length) return;
    try {
      const drafts = [];
      for (const file of Array.from(files)) {
        drafts.push(await readFileAsAttachment(file));
      }
      const result = addPendingDocuments(pendings, drafts);
      updateData((current) => ({ ...current, pendings: result.docs }));
      if (result.added.length) {
        log('上传票据影像', result.added.length + ' 张 · ' + formatBytes(result.added.reduce((sum, doc) => sum + doc.size, 0)));
        Message.success('已存入票据影像库 ' + result.added.length + ' 张');
      }
      result.rejected.forEach((item) => Message.warning(item.name + '：' + item.reason));
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '上传失败');
    }
  };

  /** 挂到凭证 */
  const confirmLink = () => {
    if (!linking || !linkVoucherId) {
      Message.warning('请选择要挂到的凭证');
      return;
    }
    const voucher = data.vouchers.find((item) => item.id === linkVoucherId);
    if (!voucher) {
      Message.error('凭证不存在');
      return;
    }
    const result = linkPendingDocument(pendings, linking.id, voucher);
    if (!result.linked) {
      Message.error('票据影像不存在');
      return;
    }
    updateData((current) => ({
      ...current,
      pendings: result.docs,
      vouchers: current.vouchers.map((item) => (item.id === result.voucher.id ? result.voucher : item)),
    }));
    log('票据挂凭证', voucher.number + ' · ' + linking.name);
    Message.success('已挂到凭证 ' + voucher.number);
    setLinking(null);
    setLinkVoucherId('');
  };

  const removePending = (doc: PendingDocument) => {
    Modal.confirm({
      title: '删除这张票据影像？',
      content: doc.name + ' 将从影像库移除，不会影响已入账的凭证。',
      okText: '删除',
      cancelText: '取消',
      onOk: () => {
        updateData((current) => ({ ...current, pendings: removePendingDocument(current.pendings ?? [], doc.id) }));
        Message.success('已删除');
      },
    });
  };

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
              发票与归组
            </Title>
            <Text type="secondary">
              一个发票号对应一张发票，多行明细自动合并；没有命中模板的发票停在需确认
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period} · 税号 {enterprise.taxNo}
              </Text>
            </div>
          </div>
          <Space>
            <input
              ref={fileRef}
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
      <Card
        style={{ marginTop: 16 }}
        title="票据影像库"
        extra={
          <Space>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {pendings.length} 张 · 已占 {formatBytes(pendingBytes)} / {formatBytes(ATTACHMENT_BUDGET_BYTES)}
            </Text>
            <input
              ref={pendingRef}
              type="file"
              accept="image/*,.pdf"
              multiple
              style={{ display: 'none' }}
              onChange={(event) => {
                void uploadPendings(event.target.files);
                event.target.value = '';
              }}
            />
            <Button size="small" icon={<IconUpload />} onClick={() => pendingRef.current?.click()}>
              上传票据
            </Button>
          </Space>
        }
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          先收票、后做账：客户发来的发票截图、回单、报销单可以先存在这里，做成凭证后再挂上去。
        </Text>
        {pendings.length === 0 ? (
          <Empty description="还没有待整理的票据" style={{ padding: '16px 0' }} />
        ) : (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 12 }}>
            {pendings.map((doc) => (
              <div
                key={doc.id}
                style={{
                  width: 168,
                  border: '1px solid var(--color-border-2, var(--color-border-2))',
                  borderRadius: 6,
                  padding: 8,
                  background: 'var(--color-bg-2)',
                }}
              >
                {isImageAttachment(doc) ? (
                  <Image src={doc.dataUrl} width={150} height={110} style={{ objectFit: 'cover', borderRadius: 4 }} />
                ) : (
                  <div
                    style={{
                      height: 110,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      background: 'var(--color-fill-2, var(--color-border-1))',
                      borderRadius: 4,
                      fontSize: 12,
                      color: 'var(--color-text-2)',
                    }}
                  >
                    PDF 文件
                  </div>
                )}
                <div style={{ fontSize: 12, marginTop: 6, wordBreak: 'break-all' }}>{doc.name}</div>
                <Text type="secondary" style={{ fontSize: 11 }}>
                  {formatBytes(doc.size)}
                </Text>
                <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                  <Button
                    size="mini"
                    type="primary"
                    onClick={() => {
                      setLinking(doc);
                      setLinkVoucherId('');
                    }}
                  >
                    挂凭证
                  </Button>
                  <Button size="mini" icon={<IconDelete />} status="danger" onClick={() => removePending(doc)}>
                    删
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal
        visible={Boolean(linking)}
        title={linking ? '把票据挂到凭证：' + linking.name : '挂到凭证'}
        onCancel={() => setLinking(null)}
        onOk={confirmLink}
        okText="挂上去"
        cancelText="取消"
        style={{ width: 520 }}
      >
        <Text type="secondary" style={{ fontSize: 12 }}>
          只能挂到本期凭证。挂上后这张票据成为该凭证的附件，并从影像库消失。
        </Text>
        <Select
          style={{ width: '100%', marginTop: 12 }}
          placeholder="选择本期凭证"
          value={linkVoucherId || undefined}
          onChange={(value) => setLinkVoucherId(String(value ?? ''))}
          showSearch
        >
          {data.vouchers.map((voucher) => (
            <Select.Option key={voucher.id} value={voucher.id}>
              {voucher.number} · {voucher.date} · {voucher.summary.slice(0, 20)}
            </Select.Option>
          ))}
        </Select>
      </Modal>


      <Card style={{ marginTop: 16 }}>
        <Tabs
          activeTab={tab}
          onChange={(key) => setTab(key as InvoiceTab)}
          extra={
            <Space size={12}>
              <Text type="secondary" style={{ whiteSpace: 'nowrap' }}>
                筛选 {filtered.length} 张 · 价税合计 {formatMoney(filteredTotal)}
              </Text>
              <Input
                allowClear
                prefix={<IconSearch />}
                placeholder="搜索发票号、对方单位或模板名"
                style={{ width: 280 }}
                value={keyword}
                onChange={setKeyword}
              />
            </Space>
          }
        >
          <Tabs.TabPane
            key="all"
            title={
              <span>
                全部 <Text type="secondary">{counts.all}</Text>
              </span>
            }
          />
          <Tabs.TabPane
            key="output"
            title={
              <span>
                销项 <Text type="secondary">{counts.output}</Text>
              </span>
            }
          />
          <Tabs.TabPane
            key="input"
            title={
              <span>
                进项 <Text type="secondary">{counts.input}</Text>
              </span>
            }
          />
          <Tabs.TabPane

            key="expense"

            title={

              <span>

                费用 <Text type="secondary">{counts.expense}</Text>

              </span>

            }

          />
          <Tabs.TabPane
            key="review"
            title={
              <span>
                需确认 <Text type="secondary">{counts.review}</Text>
              </span>
            }
          />
        </Tabs>

        <Table
          rowKey="id"
          style={{ marginTop: 8 }}
          columns={columns}
          data={filtered}
          pagination={{ pageSize: 10, showTotal: true }}
          scroll={{ x: 1180 }}
          expandedRowRender={(invoice: Invoice) => {
            const voucher = data.vouchers.find((item) => item.id === invoice.voucherId);
            return (
              <div style={{ padding: '4px 8px 12px' }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    flexWrap: 'wrap',
                    gap: 12,
                    marginBottom: 10,
                  }}
                >
                  <Space size={16}>
                    <Text bold>发票明细（{invoice.lines.length} 行）</Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      票种：{invoice.type}
                    </Text>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      综合税率：{formatTaxRate(invoice.taxRate)}
                    </Text>
                  </Space>
                  {voucher ? (
                    <Tag color="green">归属凭证：{voucher.number} · 已归组</Tag>
                  ) : (
                    <Tag color="orange">归属凭证：尚未生成</Tag>
                  )}
                </div>
                <Table
                  rowKey="id"
                  size="small"
                  pagination={false}
                  data={invoice.lines}
                  columns={lineColumns}
                />
              </div>
            );
          }}
        />
      </Card>

    </>
  );
}
