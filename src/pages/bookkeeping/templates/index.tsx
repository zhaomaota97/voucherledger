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
import { enterpriseApi, VoucherTemplateRow } from '@/utils/apiClient';
import { readTableFile } from '@/bookkeeping/readTable';
import { normalize } from '@/bookkeeping/invoiceRows';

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

export default function TemplatesPage() {
  const [rows, setRows] = useState<VoucherTemplateRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [form] = Form.useForm();

  const [editorVisible, setEditorVisible] = useState(false);
  const [editing, setEditing] = useState<VoucherTemplateRow | null>(null);
  const [entries, setEntries] = useState<any[]>([emptyEntry()]);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .templates()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const categories = useMemo(
    () => Array.from(new Set(rows.map((r) => r.category).filter(Boolean))),
    [rows]
  );

  const tplFileRef = React.useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [importPlan, setImportPlan] = useState<any[] | null>(null);

  /** 从 Excel 导入凭证模板：列 = 模板名 / 摘要 / 科目编码 / 科目名称 / 借贷方向 */
  const importTemplates = async (file?: File | null) => {
    if (!file) return;
    setImporting(true);
    try {
      const table = await readTableFile(file);
      const headerIndex = table.findIndex(
        (row) => row.some((cell) => normalize(cell).includes('科目')) && row.some((cell) => normalize(cell).includes('模板'))
      );
      const headers = (table[headerIndex >= 0 ? headerIndex : 0] || []).map((cell) => normalize(cell));
      const start = headerIndex >= 0 ? headerIndex + 1 : 1;
      const col = (names: string[]) => {
        for (const name of names) {
          const index = headers.findIndex((header) => header.includes(normalize(name)));
          if (index >= 0) return index;
        }
        return -1;
      };
      const iName = col(['模板名', '模板名称', '名称']);
      const iSummary = col(['摘要']);
      const iCode = col(['科目编码', '科目代码', '编码']);
      const iAccName = col(['科目名称', '科目']);
      const iDir = col(['方向', '借贷']);

      const groups = new Map<string, any>();
      for (let r = start; r < table.length; r += 1) {
        const row = table[r] || [];
        const cell = (i: number) => String(i >= 0 ? row[i] ?? '' : '').trim();
        const name = cell(iName);
        const code = cell(iCode);
        if (!name || !code) continue;
        if (!groups.has(name)) {
          groups.set(name, { name, category: '日常支出', summary: cell(iSummary) || name, entries: [] });
        }
        const rawDir = cell(iDir);
        groups.get(name).entries.push({
          fabstract: cell(iSummary) || name,
          accountNumber: code,
          accountName: cell(iAccName),
          direction: rawDir.includes('贷') ? 'credit' : 'debit',
        });
      }

      const plan = Array.from(groups.values());
      if (!plan.length) {
        Message.warning('没读到模板行，请确认表头有「模板名 / 科目编码」');
        return;
      }
      setImportPlan(plan);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setImporting(false);
    }
  };

  const confirmImportTemplates = async () => {
    if (!importPlan) return;
    let ok = 0;
    for (const tpl of importPlan) {
      try {
        await enterpriseApi.createVoucherTemplate({
          name: tpl.name,
          category: tpl.category,
          summary_template: tpl.summary,
          entries: tpl.entries,
        });
        ok += 1;
      } catch (e) {
        Message.error(`「${tpl.name}」导入失败：${String((e as Error).message)}`);
      }
    }
    Message.success(`已导入 ${ok} 套模板`);
    setImportPlan(null);
    load();
  };

  const openCreate = () => {
    setEditing(null);
    setEntries([emptyEntry()]);
    form.setFieldsValue({ category: '日常支出', name: '', summary_template: '' });
    setEditorVisible(true);
  };

  const openEdit = (row: VoucherTemplateRow) => {
    setEditing(row);
    setEntries((row.entries || []).length ? row.entries.map((e: any) => ({ ...e })) : [emptyEntry()]);
    form.setFieldsValue({
      category: row.category,
      name: row.name,
      summary_template: row.summary_template,
    });
    setEditorVisible(true);
  };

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
    try {
      if (editing) {
        await enterpriseApi.updateVoucherTemplate(editing.id, payload);
      } else {
        await enterpriseApi.createVoucherTemplate(payload);
      }
      Message.success('已保存');
      setEditorVisible(false);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const remove = async (row: VoucherTemplateRow) => {
    try {
      await enterpriseApi.deleteVoucherTemplate(row.id);
      Message.success('已删除');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const columns: any[] = [
    { title: '类别', dataIndex: 'category', width: 110 },
    { title: '模板名称', dataIndex: 'name', width: 200 },
    { title: '摘要', dataIndex: 'summary_template' },
    {
      title: '分录',
      dataIndex: 'entries',
      render: (es: any[]) =>
        es && es.length ? (
          <Space size={4} wrap>
            {es.map((e, i) => (
              <Tag key={i} color={e.dc === 1 ? 'arcoblue' : 'green'}>
                {e.dc === 1 ? '借' : '贷'} {e.accountNumber} {e.accountName}
                {e.amountSourceName ? ` · ${e.amountSourceName}` : ''}
              </Tag>
            ))}
          </Space>
        ) : (
          <Tag color="orange">待设置分录</Tag>
        ),
    },
    {
      title: '操作',
      width: 140,
      render: (_: unknown, row: VoucherTemplateRow) => (
        <Space>
          <a onClick={() => openEdit(row)}>编辑</a>
          <Popconfirm title="确认删除该模板？" onOk={() => remove(row)}>
            <a style={{ color: '#f53f3f' }}>删除</a>
          </Popconfirm>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>凭证模板</Typography.Title>
      <Typography.Text type="secondary">
        对应账无忧「录凭证 → 更多 → 从模板生成凭证」。任何重复性业务都能用：
        发工资、提现、付手续费、缴税，也包括固定分录的采购/销售。选模板 → 填金额 → 生成凭证；
        任意一张已有凭证也能一键「存为凭证模板」。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" onClick={openCreate}>
            新增模板
          </Button>
          <Button onClick={() => tplFileRef.current?.click()} loading={importing}>
            从 Excel 导入
          </Button>
          <input
            ref={tplFileRef}
            type="file"
            accept=".xlsx,.xls,.csv"
            style={{ display: 'none' }}
            onChange={(e) => importTemplates(e.target.files?.[0])}
          />
          <Tag color="arcoblue">共 {rows.length} 条</Tag>
          <Tag color={rows.filter((r) => (r.entries || []).length).length ? 'green' : 'orange'}>
            已配分录 {rows.filter((r) => (r.entries || []).length).length} 条
          </Tag>
        </Space>
        <Table rowKey="id" loading={loading} columns={columns} data={rows} pagination={{ pageSize: 10 }} />
      </Card>

      <Modal
        visible={!!importPlan}
        title="确认导入凭证模板"
        onCancel={() => setImportPlan(null)}
        onOk={confirmImportTemplates}
        okText={`导入 ${(importPlan || []).length} 套模板`}
        style={{ width: 760 }}
      >
        <Table
          rowKey="name"
          size="small"
          pagination={false}
          data={importPlan || []}
          columns={[
            { title: '模板名', dataIndex: 'name', width: 180 },
            { title: '摘要', dataIndex: 'summary', ellipsis: true },
            { title: '分录数', render: (_: any, r: any) => r.entries.length, width: 90 },
            {
              title: '分录预览',
              render: (_: any, r: any) =>
                r.entries.map((e: any, i: number) => (
                  <div key={i} style={{ fontSize: 12, color: '#4e5969' }}>
                    {e.direction === 'debit' ? '借' : '贷'} {e.accountNumber} {e.accountName}
                  </div>
                )),
            },
          ]}
        />
      </Modal>

      <Modal
        title={editing ? '编辑凭证模板' : '新增凭证模板'}
        visible={editorVisible}
        onOk={save}
        onCancel={() => setEditorVisible(false)}
        style={{ width: 820 }}
      >
        <Form form={form} layout="vertical">
          <Space size={12} align="start">
            <Form.Item label="类别" field="category" style={{ width: 160 }}>
              <Select allowCreate placeholder="工资 / 日常支出 / 税金">
                {categories.map((c) => (
                  <Select.Option key={c} value={c}>
                    {c}
                  </Select.Option>
                ))}
              </Select>
            </Form.Item>
            <Form.Item label="模板名称" field="name" rules={[{ required: true }]} style={{ width: 220 }}>
              <Input placeholder="如 计提工资" />
            </Form.Item>
            <Form.Item label="摘要" field="summary_template" style={{ width: 260 }}>
              <Input placeholder="如 计提【期间】工资" />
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
    </div>
  );
}
