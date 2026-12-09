import React, { useRef, useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Form,
  Input,
  InputNumber,
  Message,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDownload, IconPlus } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { parseInvoiceFile } from '@/bookkeeping/importInvoices';
import type { Invoice, Voucher } from '@/bookkeeping/types';
import { createManualVoucher, formatDate, formatMoney, generateVouchers, quickEntryLabels, QuickEntryType } from '@/bookkeeping/utils';

const { Title, Text } = Typography;

export default function LedgerPage() {
  const { enterprise, data, updateData } = useEnterprise();
  const [importing, setImporting] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualType, setManualType] = useState<QuickEntryType>('salary');
  const [manualAmount, setManualAmount] = useState<number | undefined>();
  const [manualSummary, setManualSummary] = useState('');
  const [manualDate, setManualDate] = useState('2026-11-30');
  const fileRef = useRef<HTMLInputElement>(null);

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const parsed = await parseInvoiceFile(file, enterprise.name);
      const existing = new Set(data.invoices.map((invoice) => invoice.number));
      const unique = parsed.filter((invoice) => !existing.has(invoice.number));
      if (!unique.length) throw new Error('没有新的发票，文件中可能都是已导入数据');
      const created = generateVouchers(unique, data.vouchers);
      const voucherByInvoice = new Map<string, string>();
      created.forEach((voucher) => voucher.invoiceIds.forEach((id) => voucherByInvoice.set(id, voucher.id)));
      updateData((current) => ({
        invoices: [
          ...unique.map((invoice) => ({ ...invoice, status: 'generated' as const, voucherId: voucherByInvoice.get(invoice.id) })),
          ...current.invoices,
        ],
        vouchers: [...created, ...current.vouchers],
      }));
      Message.success(`已导入 ${unique.length} 张发票，生成 ${created.length} 张凭证`);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '导入失败，请检查表格格式');
    } finally {
      setImporting(false);
    }
  };

  const createManual = () => {
    if (!manualAmount || manualAmount <= 0) {
      Message.error('请输入正确的金额');
      return;
    }
    const voucher = createManualVoucher(manualType, manualAmount, manualSummary, manualDate, data.vouchers);
    updateData((current) => ({ ...current, vouchers: [voucher, ...current.vouchers] }));
    setManualOpen(false);
    Message.success('已生成无票业务凭证');
  };

  const voucherColumns = [
    { title: '摘要', dataIndex: 'summary' },
    { title: '会计科目', render: (_: unknown, entry) => `${entry.accountCode} ${entry.accountName}` },
    { title: '借方', align: 'right' as const, render: (_: unknown, entry) => entry.debit ? formatMoney(entry.debit) : '' },
    { title: '贷方', align: 'right' as const, render: (_: unknown, entry) => entry.credit ? formatMoney(entry.credit) : '' },
  ];

  const columns = [
    { title: '日期', dataIndex: 'date', width: 105, render: (date: string) => formatDate(date) },
    { title: '凭证号', dataIndex: 'number', width: 150 },
    { title: '摘要', dataIndex: 'summary', ellipsis: true },
    {
      title: '来源',
      dataIndex: 'source',
      width: 95,
      render: (source: Voucher['source']) => (
        <Tag color={source === 'invoice' ? 'green' : source === 'closing' ? 'orange' : 'gray'}>
          {source === 'invoice' ? '发票生成' : source === 'closing' ? '期末结转' : '口头记账'}
        </Tag>
      ),
    },
    {
      title: '关联发票',
      width: 210,
      render: (_: unknown, voucher: Voucher) => {
        const linked = data.invoices.filter((invoice) => voucher.invoiceIds.includes(invoice.id));
        return linked.length ? <Text ellipsis>{linked.map((invoice) => invoice.number).join('、')}</Text> : <Tag>无票</Tag>;
      },
    },
    {
      title: '借方合计',
      align: 'right' as const,
      width: 120,
      render: (_: unknown, voucher: Voucher) => formatMoney(voucher.entries.reduce((sum, entry) => sum + entry.debit, 0)),
    },
  ];

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, alignItems: 'flex-start' }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>财务台账</Title>
            <Text type="secondary">{enterprise.name} · {enterprise.period} · {enterprise.taxNo}</Text>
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
            <Button icon={<IconPlus />} onClick={() => setManualOpen(true)}>口头记账</Button>
            <Button type="primary" icon={<IconDownload />} loading={importing} onClick={() => fileRef.current?.click()}>导入发票</Button>
          </Space>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="id"
          columns={columns}
          data={data.vouchers}
          pagination={false}
          expandedRowRender={(voucher: Voucher) => {
            const linked = data.invoices.filter((invoice) => voucher.invoiceIds.includes(invoice.id));
            return (
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(260px, .5fr)', gap: 16 }}>
                <Table
                  rowKey="id"
                  columns={voucherColumns}
                  data={voucher.entries}
                  pagination={false}
                  size="small"
                  footer={() => (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 32 }}>
                      <span>借方 {formatMoney(voucher.entries.reduce((sum, entry) => sum + entry.debit, 0))}</span>
                      <span>贷方 {formatMoney(voucher.entries.reduce((sum, entry) => sum + entry.credit, 0))}</span>
                    </div>
                  )}
                />
                <div>
                  <Text bold>关联原始发票</Text>
                  <div style={{ marginTop: 10 }}>
                    {linked.length ? linked.map((invoice: Invoice) => (
                      <div key={invoice.id} style={{ padding: '9px 0', borderBottom: '1px solid var(--color-border-2)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12 }}>
                          <Text bold>{invoice.counterparty}</Text>
                          <Text>{formatMoney(invoice.total)}</Text>
                        </div>
                        <Text type="secondary" style={{ fontSize: 12 }}>{invoice.number}</Text>
                      </div>
                    )) : <Text type="secondary">无票业务，仅保留记账凭证。</Text>}
                  </div>
                </div>
              </div>
            );
          }}
        />
      </Card>

      <Modal
        title="口头记账"
        visible={manualOpen}
        onCancel={() => setManualOpen(false)}
        onOk={createManual}
        okText="生成凭证"
        cancelText="取消"
      >
        <Form layout="vertical">
          <Form.Item label="业务类型">
            <Select value={manualType} onChange={(value) => setManualType(value as QuickEntryType)}>
              {(Object.keys(quickEntryLabels) as QuickEntryType[]).map((key) => <Select.Option key={key} value={key}>{quickEntryLabels[key]}</Select.Option>)}
            </Select>
          </Form.Item>
          <Form.Item label="金额" required>
            <InputNumber value={manualAmount} onChange={setManualAmount} placeholder="0.00" style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item label="摘要">
            <Input value={manualSummary} onChange={setManualSummary} placeholder="例如：计提11月员工工资" />
          </Form.Item>
          <Form.Item label="凭证日期">
            <DatePicker value={manualDate} onChange={(value) => setManualDate(value)} style={{ width: '100%' }} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
