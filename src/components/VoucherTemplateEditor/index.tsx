import React, { useEffect, useState } from 'react';
import { Button, Card, Divider, Form, Input, Message, Select, Space, Spin, Typography } from '@arco-design/web-react';
import { enterpriseApi, VoucherTemplateRow } from '@/utils/apiClient';

const AMOUNT_SOURCES = [
  { label: '手工录入金额', value: 0 },
  { label: '金额', value: 1 },
  { label: '税额', value: 2 },
  { label: '合计金额', value: 3 },
  { label: '基本工资', value: 15 },
  { label: '实发工资', value: 14 },
  { label: '社保', value: 11 },
  { label: '公积金', value: 12 },
  { label: '个税', value: 13 },
];

const emptyEntry = () => ({ dc: 1, accountNumber: '', accountName: '', amountSource: 0 });

const { Title } = Typography;

/** 凭证模板编辑器（独立页签使用） */
export default function VoucherTemplateEditor({
  templateId,
  onDone,
}: {
  templateId?: string;
  onDone: () => void;
}) {
  const [form] = Form.useForm();
  const [entries, setEntries] = useState<any[]>([emptyEntry()]);
  const [categories, setCategories] = useState<string[]>([]);
  const [row, setRow] = useState<VoucherTemplateRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    enterpriseApi
      .templates()
      .then((res) => {
        if (cancelled) return;
        const items = res.items || [];
        setCategories(Array.from(new Set(items.map((t: any) => t.category).filter(Boolean))) as string[]);
        if (templateId) {
          const hit = items.find((t: any) => String(t.id) === String(templateId)) || null;
          setRow(hit);
          if (hit) {
            setEntries(
              (hit.entries || []).length ? (hit.entries || []).map((e: any) => ({ ...e })) : [emptyEntry()],
            );
            form.setFieldsValue({
              category: hit.category,
              name: hit.name,
              summary_template: hit.summary_template,
            });
          } else {
            Message.error('模板不存在或已被删除');
          }
        } else {
          form.setFieldsValue({ category: '日常支出', name: '', summary_template: '' });
        }
      })
      .catch((e) => Message.error(String(e.message || e)))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [templateId]);

  const save = async () => {
    const values = await form.validate();
    const payload = {
      category: values.category || '',
      name: values.name,
      summary_template: values.summary_template || '',
      entries: entries
        .filter((e) => e.accountNumber)
        .map((e, i) => ({
          seq: i + 1,
          dc: Number(e.dc),
          side: Number(e.dc) === 1 ? 'debit' : 'credit',
          accountNumber: e.accountNumber,
          accountName: e.accountName || '',
          amountSource: Number(e.amountSource),
          amountSourceName:
            AMOUNT_SOURCES.find((s) => s.value === Number(e.amountSource))?.label || '手工录入金额',
          fabstract: e.fabstract || '',
        })),
      enabled: true,
      version: '1',
    };
    setSaving(true);
    try {
      if (row) await enterpriseApi.updateVoucherTemplate(row.id, payload);
      else await enterpriseApi.createVoucherTemplate(payload);
      Message.success('已保存');
      onDone();
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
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
        {row ? `编辑凭证模板 · ${row.name}` : '新增凭证模板'}
      </Title>
      <Form form={form} layout="vertical">
        <Space size={12} align="start" wrap>
          <Form.Item label="类别" field="category" style={{ width: 180 }}>
            <Select allowCreate placeholder="工资 / 日常支出 / 税金">
              {categories.map((c) => (
                <Select.Option key={c} value={c}>
                  {c}
                </Select.Option>
              ))}
            </Select>
          </Form.Item>
          <Form.Item label="模板名称" field="name" rules={[{ required: true }]} style={{ width: 240 }}>
            <Input placeholder="如：计提工资" />
          </Form.Item>
          <Form.Item label="摘要" field="summary_template" style={{ width: 300 }}>
            <Input placeholder="如：计提【期间】工资" />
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
            style={{ width: 160 }}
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
          <Button type="primary" loading={saving} onClick={save}>
            保存模板
          </Button>
        </Space>
      </div>
    </Card>
  );
}
