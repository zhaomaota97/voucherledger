import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Divider,
  Form,
  Input,
  InputNumber,
  Message,
  Modal,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { enterpriseApi, TicketTemplateRow } from '@/utils/apiClient';
import {
  buildVoucherFromTemplate,
  matchTemplate,
  TicketTemplate,
} from '@/bookkeeping/templateEngine';

const TICKET_TYPES = [
  { label: '销售发票', value: '1001' },
  { label: '采购普通发票', value: '2001' },
  { label: '采购专用发票', value: '2002' },
  { label: '费用票据', value: '4001' },
  { label: '银行票据', value: '3001' },
];

export const AMOUNT_SOURCES = [
  { label: '金额', value: 1 },
  { label: '税额', value: 2 },
  { label: '合计金额', value: 3 },
  { label: '增值税', value: 5 },
  { label: '城建税', value: 6 },
  { label: '教育费附加', value: 7 },
  { label: '地方教育附加', value: 8 },
  { label: '公司部分', value: 9 },
  { label: '个人部分', value: 10 },
  { label: '社保', value: 11 },
  { label: '公积金', value: 12 },
  { label: '个税', value: 13 },
  { label: '实发工资', value: 14 },
  { label: '基本工资', value: 15 },
  { label: '-金额', value: 69 },
];

const emptyEntry = () => ({ dc: 1, accountNumber: '', accountName: '', amountSource: 3 });

export default function TicketTemplatesPage() {
  const [rows, setRows] = useState<TicketTemplateRow[]>([]);
  const [type, setType] = useState<string>('全部');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();

  const [editorVisible, setEditorVisible] = useState(false);
  const [editing, setEditing] = useState<TicketTemplateRow | null>(null);
  const [entries, setEntries] = useState<any[]>([emptyEntry()]);

  const [trialVisible, setTrialVisible] = useState(false);
  const [trialTpl, setTrialTpl] = useState<TicketTemplateRow | null>(null);
  const [trialAmount, setTrialAmount] = useState(1000);
  const [trialTax, setTrialTax] = useState(130);
  const [trialTotal, setTrialTotal] = useState(1130);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .ticketTemplates()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const types = useMemo(
    () => ['全部', ...TICKET_TYPES.map((t) => t.value)],
    []
  );
  const typeName = (v: string) => TICKET_TYPES.find((t) => t.value === String(v))?.label || v;
  const filtered = type === '全部' ? rows : rows.filter((r) => String(r.ticket_type) === type);

  const openCreate = () => {
    setEditing(null);
    setEntries([emptyEntry()]);
    form.setFieldsValue({
      ticket_type: '1001',
      seq: (rows.length || 0) + 1,
      settle_type: '',
      biz_type: '',
      summary_template: '',
    });
    setEditorVisible(true);
  };

  const openEdit = (row: TicketTemplateRow) => {
    setEditing(row);
    setEntries((row.entries || []).length ? row.entries.map((e: any) => ({ ...e })) : [emptyEntry()]);
    form.setFieldsValue({
      ticket_type: String(row.ticket_type),
      seq: row.seq,
      settle_type: row.settle_type,
      biz_type: row.biz_type,
      summary_template: row.summary_template,
    });
    setEditorVisible(true);
  };

  const save = async () => {
    const values = await form.validate();
    const payload = {
      ticket_type: String(values.ticket_type),
      seq: Number(values.seq) || 1,
      settle_type: values.settle_type || '',
      biz_type: values.biz_type || '',
      summary_template: values.summary_template || '',
      entries: entries
        .filter((e) => e.accountNumber)
        .map((e, i) => ({
          seq: i + 1,
          dc: Number(e.dc),
          side: Number(e.dc) === 1 ? 'debit' : 'credit',
          accountNumber: e.accountNumber,
          accountName: e.accountName || '',
          amountSource: Number(e.amountSource) || 3,
          amountSourceName:
            AMOUNT_SOURCES.find((s) => s.value === Number(e.amountSource))?.label || '合计金额',
          fabstract: e.fabstract || '',
        })),
    };
    if (!payload.entries.length) {
      Message.error('至少需要一条分录');
      return;
    }
    try {
      if (editing) {
        await enterpriseApi.updateTicketTemplate(editing.id, payload);
      } else {
        await enterpriseApi.createTicketTemplate(payload);
      }
      Message.success('已保存');
      setEditorVisible(false);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const remove = async (row: TicketTemplateRow) => {
    try {
      await enterpriseApi.deleteTicketTemplate(row.id);
      Message.success('已删除');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const trialResult = useMemo(() => {
    if (!trialTpl) return null;
    return buildVoucherFromTemplate(trialTpl as unknown as TicketTemplate, {
      amount: Number(trialAmount) || 0,
      tax: Number(trialTax) || 0,
      total: Number(trialTotal) || 0,
    });
  }, [trialTpl, trialAmount, trialTax, trialTotal]);

  const columns: any[] = [
    { title: '票据类型', dataIndex: 'ticket_type', width: 130, render: (v: string) => typeName(v) },
    { title: '序号', dataIndex: 'seq', width: 70 },
    { title: '结算方式', dataIndex: 'settle_type', width: 110 },
    { title: '业务类型', dataIndex: 'biz_type', width: 140 },
    { title: '摘要', dataIndex: 'summary_template', width: 130 },
    {
      title: '分录',
      dataIndex: 'entries',
      render: (es: any[]) => (
        <Space size={4} wrap>
          {(es || []).map((e, i) => (
            <Tag key={i} color={e.dc === 1 ? 'arcoblue' : 'green'}>
              {e.dc === 1 ? '借' : '贷'} {e.accountNumber} {e.accountName} · {e.amountSourceName}
            </Tag>
          ))}
        </Space>
      ),
    },
    {
      title: '操作',
      width: 170,
      render: (_: unknown, row: TicketTemplateRow) => (
        <Space>
          <a onClick={() => openEdit(row)}>编辑</a>
          <a
            onClick={() => {
              setTrialTpl(row);
              setTrialVisible(true);
            }}
          >
            试算
          </a>
          <Popconfirm title="确认删除该模板？" onOk={() => remove(row)}>
            <a style={{ color: '#f53f3f' }}>删除</a>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>票据凭证模板</Typography.Title>
      <Typography.Text type="secondary">
        票据 → 凭证的生成规则。来自账无忧 44 条模板（销售 2 / 采购普票 6 / 采购专票 6 / 费用 13 / 银行 17），
        每条都带借贷科目与取数来源；可在此新增、修改、删除，并用「试算」看生成的凭证是否平衡。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={openCreate}>
            新增模板
          </Button>
          <span>票据类型：</span>
          <Select value={type} onChange={setType} style={{ width: 160 }}>
            {types.map((t) => (
              <Select.Option key={t} value={t}>
                {t === '全部' ? '全部' : typeName(t)}
              </Select.Option>
            ))}
          </Select>
          <Tag color="arcoblue">共 {filtered.length} 条</Tag>
        </Space>
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          data={filtered}
          pagination={{ pageSize: 10 }}
          scroll={{ x: 1100 }}
        />
      </Card>

      <Modal
        title={editing ? '编辑票据凭证模板' : '新增票据凭证模板'}
        visible={editorVisible}
        onOk={save}
        onCancel={() => setEditorVisible(false)}
        style={{ width: 860 }}
      >
        <Form form={form} layout="vertical">
          <Space size={12} style={{ width: '100%' }} align="start">
            <Form.Item label="票据类型" field="ticket_type" rules={[{ required: true }]} style={{ width: 180 }}>
              <Select>
                {TICKET_TYPES.map((t) => (
                  <Select.Option key={t.value} value={t.value}>
                    {t.label}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
            <Form.Item label="序号" field="seq" style={{ width: 90 }}>
              <InputNumber min={1} />
            </Form.Item>
            <Form.Item label="结算方式" field="settle_type" style={{ width: 140 }}>
              <Input placeholder="现金 / 往来结算" />
            </Form.Item>
            <Form.Item label="业务类型" field="biz_type" style={{ width: 160 }}>
              <Input placeholder="如 采购原材料" />
            </Form.Item>
            <Form.Item label="摘要" field="summary_template" style={{ width: 160 }}>
              <Input />
            </Form.Item>
          </Space>
        </Form>

        <Divider orientation="left">分录</Divider>
        {entries.map((e, i) => (
          <Space key={i} size={8} style={{ marginBottom: 8 }} align="center">
            <Select
              value={e.dc}
              style={{ width: 80 }}
              onChange={(v) => {
                const next = [...entries];
                next[i] = { ...e, dc: v };
                setEntries(next);
              }}
            >
              <Select.Option value={1}>借</Select.Option>
              <Select.Option value={-1}>贷</Select.Option>
            </Select>
            <Input
              placeholder="科目编码"
              value={e.accountNumber}
              style={{ width: 130 }}
              onChange={(v) => {
                const next = [...entries];
                next[i] = { ...e, accountNumber: v };
                setEntries(next);
              }}
            />
            <Input
              placeholder="科目名称"
              value={e.accountName}
              style={{ width: 150 }}
              onChange={(v) => {
                const next = [...entries];
                next[i] = { ...e, accountName: v };
                setEntries(next);
              }}
            />
            <Select
              value={e.amountSource}
              style={{ width: 130 }}
              onChange={(v) => {
                const next = [...entries];
                next[i] = { ...e, amountSource: v };
                setEntries(next);
              }}
            >
              {AMOUNT_SOURCES.map((s) => (
                <Select.Option key={s.value} value={s.value}>
                  {s.label}
                </Select.Option>
              ))}
            </Select>
            <a
              style={{ color: '#f53f3f' }}
              onClick={() => setEntries(entries.filter((_, idx) => idx !== i))}
            >
              删除
            </a>
          </Space>
        ))}
        <Button size="small" onClick={() => setEntries([...entries, emptyEntry()])}>
          + 添加分录
        </Button>
      </Modal>

      <Modal
        title="试算：按模板生成凭证"
        visible={trialVisible}
        onCancel={() => setTrialVisible(false)}
        footer={null}
        style={{ width: 720 }}
      >
        <Space style={{ marginBottom: 12 }}>
          <span>金额</span>
          <InputNumber value={trialAmount} onChange={(v) => setTrialAmount(Number(v) || 0)} style={{ width: 110 }} />
          <span>税额</span>
          <InputNumber value={trialTax} onChange={(v) => setTrialTax(Number(v) || 0)} style={{ width: 110 }} />
          <span>合计</span>
          <InputNumber value={trialTotal} onChange={(v) => setTrialTotal(Number(v) || 0)} style={{ width: 110 }} />
        </Space>
        {trialResult && (
          <Table
            rowKey={(r: any) => `${r.accountNumber}-${r.subject}`}
            size="small"
            pagination={false}
            data={trialResult.lines}
            columns={[
              { title: '摘要', dataIndex: 'summary' },
              { title: '科目', dataIndex: 'subject' },
              { title: '借方', dataIndex: 'debit', align: 'right' },
              { title: '贷方', dataIndex: 'credit', align: 'right' },
            ] as any}
            summary={() => (
              <div style={{ marginTop: 8 }}>
                合计 借 {trialResult.debit.toFixed(2)} / 贷 {trialResult.credit.toFixed(2)}{' '}
                {trialResult.balanced ? (
                  <Tag color="green">平衡</Tag>
                ) : (
                  <Tag color="red">不平衡，请检查取数来源</Tag>
                )}
              </div>
            )}
          />
        )}
      </Modal>
    </div>
  );
}
