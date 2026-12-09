import React, { useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Form,
  Input,
  Message,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconEdit, IconPlus } from '@arco-design/web-react/icon';

const { Title, Text } = Typography;

interface VoucherTemplate {
  id: string;
  name: string;
  businessType: string;
  scope: string;
  debit: string;
  credit: string;
  enabled: boolean;
  updatedAt: string;
}

const initialTemplates: VoucherTemplate[] = [
  { id: 'tpl-1', name: '销项服务收入', businessType: '销售发票', scope: '全部企业', debit: '应收账款 / 银行存款', credit: '主营业务收入 / 应交税费—销项税额', enabled: true, updatedAt: '2026-11-30 16:20' },
  { id: 'tpl-2', name: '进项费用—云服务', businessType: '采购发票', scope: '全部企业', debit: '管理费用—云服务费 / 应交税费—进项税额', credit: '银行存款', enabled: true, updatedAt: '2026-11-30 16:20' },
  { id: 'tpl-3', name: '进项费用—办公用品', businessType: '采购发票', scope: '全部企业', debit: '管理费用—办公费 / 应交税费—进项税额', credit: '应付账款', enabled: true, updatedAt: '2026-11-30 16:20' },
  { id: 'tpl-4', name: '工资计提', businessType: '无票业务', scope: '全部企业', debit: '管理费用—工资', credit: '应付职工薪酬', enabled: true, updatedAt: '2026-11-30 16:20' },
  { id: 'tpl-5', name: '期末损益结转', businessType: '期末结转', scope: '全部企业', debit: '主营业务收入', credit: '本年利润 / 成本费用科目', enabled: true, updatedAt: '2026-11-30 16:20' },
];

const emptyForm = { name: '', businessType: '采购发票', scope: '全部企业', debit: '', credit: '', enabled: true };

export default function TemplatesPage() {
  const [templates, setTemplates] = useState(initialTemplates);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setOpen(true);
  };

  const openEdit = (record: VoucherTemplate) => {
    setEditingId(record.id);
    setForm({ name: record.name, businessType: record.businessType, scope: record.scope, debit: record.debit, credit: record.credit, enabled: record.enabled });
    setOpen(true);
  };

  const save = () => {
    if (!form.name.trim() || !form.debit.trim() || !form.credit.trim()) {
      Message.error('请填写模板名称和借贷规则');
      return;
    }
    if (editingId) {
      setTemplates((current) => current.map((item) => item.id === editingId ? { ...item, ...form, updatedAt: '2026-12-10 10:00' } : item));
      Message.success('模板已更新');
    } else {
      setTemplates((current) => [{ id: `tpl-${Date.now()}`, ...form, updatedAt: '2026-12-10 10:00' }, ...current]);
      Message.success('模板已创建');
    }
    setOpen(false);
  };

  const toggle = (id: string, enabled: boolean) => {
    setTemplates((current) => current.map((item) => item.id === id ? { ...item, enabled, updatedAt: '2026-12-10 10:00' } : item));
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>凭证模板</Title>
            <Text type="secondary">机构模板空间 · 模板属于代账机构，适用于其下的企业账套</Text>
          </div>
          <Button type="primary" icon={<IconPlus />} onClick={openCreate}>新建模板</Button>
        </div>
        <Alert style={{ marginTop: 16 }} type="info" showIcon content="模板在企业之上统一维护。企业账套只决定启用哪些模板，以及模板中的科目映射。" />
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="id"
          pagination={false}
          data={templates}
          columns={[
            { title: '模板名称', dataIndex: 'name', width: 180 },
            { title: '业务类型', dataIndex: 'businessType', width: 120 },
            { title: '适用范围', dataIndex: 'scope', width: 130 },
            { title: '借方规则', dataIndex: 'debit' },
            { title: '贷方规则', dataIndex: 'credit' },
            { title: '更新时间', dataIndex: 'updatedAt', width: 155 },
            {
              title: '状态',
              dataIndex: 'enabled',
              width: 90,
              render: (enabled: boolean, record: VoucherTemplate) => <Switch size="small" checked={enabled} onChange={(value) => toggle(record.id, value)} />,
            },
            {
              title: '操作',
              width: 90,
              render: (_: unknown, record: VoucherTemplate) => <Button type="text" size="small" icon={<IconEdit />} onClick={() => openEdit(record)}>编辑</Button>,
            },
          ]}
        />
      </Card>

      <Modal
        title={editingId ? '编辑凭证模板' : '新建凭证模板'}
        visible={open}
        onCancel={() => setOpen(false)}
        onOk={save}
        okText="保存"
        cancelText="取消"
        style={{ width: 620 }}
      >
        <Form layout="vertical">
          <Form.Item label="模板名称" required>
            <Input value={form.name} onChange={(value) => setForm({ ...form, name: value })} placeholder="例如：进项费用—差旅费" />
          </Form.Item>
          <Space size={16} style={{ width: '100%' }}>
            <Form.Item label="业务类型" style={{ flex: 1 }}>
              <Select value={form.businessType} onChange={(value) => setForm({ ...form, businessType: value })}>
                <Select.Option value="销售发票">销售发票</Select.Option>
                <Select.Option value="采购发票">采购发票</Select.Option>
                <Select.Option value="无票业务">无票业务</Select.Option>
                <Select.Option value="期末结转">期末结转</Select.Option>
              </Select>
            </Form.Item>
            <Form.Item label="适用范围" style={{ flex: 1 }}>
              <Select value={form.scope} onChange={(value) => setForm({ ...form, scope: value })}>
                <Select.Option value="全部企业">全部企业</Select.Option>
                <Select.Option value="指定企业">指定企业</Select.Option>
              </Select>
            </Form.Item>
          </Space>
          <Form.Item label="借方规则" required>
            <Input value={form.debit} onChange={(value) => setForm({ ...form, debit: value })} placeholder="例如：管理费用—差旅费 / 应交税费—进项税额" />
          </Form.Item>
          <Form.Item label="贷方规则" required>
            <Input value={form.credit} onChange={(value) => setForm({ ...form, credit: value })} placeholder="例如：银行存款" />
          </Form.Item>
          <Form.Item label="启用状态">
            <Switch checked={form.enabled} onChange={(value) => setForm({ ...form, enabled: value })} />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
}
