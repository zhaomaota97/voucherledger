import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  InputNumber,
  Message,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { useHistory, useLocation } from 'react-router-dom';
import { enterpriseApi } from '@/utils/apiClient';
import { buildVoucherFromTemplate, TicketTemplate } from '@/bookkeeping/templateEngine';

const { Title } = Typography;

/** 票据模板试算（独立页签） */
export default function TicketTemplatePreviewPage() {
  const history = useHistory();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const templateId = params.get('id') || '';

  const [tpl, setTpl] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [amount, setAmount] = useState(Number(params.get('amount')) || 1000);
  const [tax, setTax] = useState(Number(params.get('tax')) || 130);
  const [total, setTotal] = useState(Number(params.get('total')) || 1130);

  useEffect(() => {
    enterpriseApi
      .ticketTemplates()
      .then((res) => {
        const hit = (res.items || []).find((t: any) => String(t.id) === String(templateId)) || null;
        setTpl(hit);
        if (!hit) Message.error('模板不存在或已被删除');
      })
      .catch((e) => Message.error(String(e.message || e)))
      .finally(() => setLoading(false));
  }, [templateId]);

  const result = useMemo(() => {
    if (!tpl) return null;
    return buildVoucherFromTemplate(tpl as unknown as TicketTemplate, {
      amount: Number(amount) || 0,
      tax: Number(tax) || 0,
      total: Number(total) || 0,
    });
  }, [tpl, amount, tax, total]);

  if (loading) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <Spin />
      </div>
    );
  }

  if (!tpl) {
    return (
      <div style={{ padding: 24 }}>
        <Alert type="warning" content="模板不存在或已被删除。" />
        <Button style={{ marginTop: 12 }} onClick={() => history.push('/bookkeeping/ticket-templates')}>
          返回模板列表
        </Button>
      </div>
    );
  }

  return (
    <Card>
      <Title heading={6} style={{ marginTop: 0 }}>
        试算：按模板生成凭证
      </Title>
      <Space style={{ marginBottom: 12 }} wrap>
        <span>金额</span>
        <InputNumber value={amount} onChange={(v) => setAmount(Number(v) || 0)} style={{ width: 110 }} />
        <span>税额</span>
        <InputNumber value={tax} onChange={(v) => setTax(Number(v) || 0)} style={{ width: 110 }} />
        <span>合计</span>
        <InputNumber value={total} onChange={(v) => setTotal(Number(v) || 0)} style={{ width: 110 }} />
      </Space>
      {result && (
        <Table
          rowKey={(r: any) => `${r.accountNumber}-${r.subject}`}
          size="small"
          pagination={false}
          data={result.lines}
          columns={
            [
              { title: '摘要', dataIndex: 'summary' },
              { title: '科目', dataIndex: 'subject' },
              { title: '借方', dataIndex: 'debit', align: 'right' },
              { title: '贷方', dataIndex: 'credit', align: 'right' },
            ] as any
          }
          summary={() => (
            <div style={{ marginTop: 8 }}>
              合计 借 {result.debit.toFixed(2)} / 贷 {result.credit.toFixed(2)}{' '}
              {result.balanced ? <Tag color="green">平衡</Tag> : <Tag color="red">不平衡，请检查取数来源</Tag>}
            </div>
          )}
        />
      )}
      <div style={{ marginTop: 16 }}>
        <Button onClick={() => history.push(`/bookkeeping/ticket-template-edit?id=${tpl.id}`)}>编辑此模板</Button>
      </div>
    </Card>
  );
}
