import React, { useEffect, useState } from 'react';
import {
  Button,
  Card,
  Divider,
  Form,
  Input,
  InputNumber,
  Message,
  Select,
  Space,
  Spin,
  Typography,
} from '@arco-design/web-react';
import { useHistory } from 'react-router-dom';
import { enterpriseApi, TicketTemplateRow } from '@/utils/apiClient';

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

const { Title } = Typography;

/** 票据凭证模板编辑器（独立页签使用） */
export default function TicketTemplateEditor({
  templateId,
  onDone,
}: {
  templateId?: string;
  onDone: () => void;
}) {
  const history = useHistory();
  const [form] = Form.useForm();
  const [entries, setEntries] = useState<any[]>([emptyEntry()]);
  const [row, setRow] = useState<TicketTemplateRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    enterpriseApi
      .ticketTemplates()
      .then((res) => {
        if (cancelled) return;
        const items = res.items || [];
        if (templateId) {
          const hit = items.find((t: any) => String(t.id) === String(templateId)) || null;
          setRow(hit);
          if (hit) {
            setEntries(
              (hit.entries || []).length ? (hit.entries || []).map((e: any) => ({ ...e })) : [emptyEntry()],
            );
            form.setFieldsValue({
              ticket_type: String(hit.ticket_type),
              seq: hit.seq,
              settle_type: hit.settle_type,
              biz_type: hit.biz_type,
              summary_template: hit.summary_template,
            });
          } else {
            Message.error('模板不存在或已被删除');
          }
        } else {
          form.setFieldsValue({
            ticket_type: '1001',
            seq: items.length + 1,
            settle_type: '',
            biz_type: '',
            summary_template: '',
          });
        }
      })
      .catch((e) => Message.error(String(e.message || e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  const buildPayload = async () => {
    const values = await form.validate();
    return {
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
  };

  const persist = async () => {
    const payload = await buildPayload();
    if (!payload.entries.length) {
      Message.error('至少需要一条分录');
      return null;
    }
    setSaving(true);
    try {
      const res = row
        ? await enterpriseApi.updateTicketTemplate(row.id, payload)
        : await enterpriseApi.createTicketTemplate(payload);
      Message.success('已保存');
      return (res as any)?.id || row?.id || null;
    } catch (e) {
      Message.error(String((e as Error).message));
      return null;
    } finally {
      setSaving(false);
    }
  };

  const save = async () => {
    const id = await persist();
    if (id !== null || row) onDone();
  };

  const saveAndTrial = async () => {
    const id = await persist();
    if (id != null) history.push(`/bookkeeping/ticket-template-preview?id=${id}`);
  };

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <Spin />
      </div>
    );
  }

  return (
    <Card>
      <Title heading={6} style={{ marginTop: 0 }}>
        {row ? `编辑票据凭证模板 #${row.seq}` : '新增票据凭证模板'}
      </Title>
      <Form form={form} layout="vertical">
        <Space size={12} style={{ width: '100%' }} align="start" wrap>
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
            <Input placeholder="如：采购原材料" />
          </Form.Item>
          <Form.Item label="摘要" field="summary_template" style={{ width: 180 }}>
            <Input />
          </Form.Item>
        </Space>
      </Form>

      <Divider orientation="left">分录</Divider>
      {entries.map((e, i) => (
        <Space key={i} size={8} style={{ marginBottom: 8 }} align="center" wrap>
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
            style={{ width: 150 }}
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
          <a style={{ color: '#f53f3f' }} onClick={() => setEntries(entries.filter((_, idx) => idx !== i))}>
            删除
          </a>
        </Space>
      ))}
      <Button size="small" onClick={() => setEntries([...entries, emptyEntry()])}>
        + 添加分录
      </Button>

      <div style={{ marginTop: 20, textAlign: 'right' }}>
        <Space>
          <Button onClick={onDone}>取消</Button>
          <Button loading={saving} onClick={saveAndTrial}>
            保存并试算
          </Button>
          <Button type="primary" loading={saving} onClick={save}>
            保存模板
          </Button>
        </Space>
      </div>
    </Card>
  );
}
