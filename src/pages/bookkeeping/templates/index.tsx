import React, { useEffect, useState } from 'react';
import {
  Alert,
  Card,
  Message,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { enterpriseApi, VoucherTemplateRow } from '@/utils/apiClient';

export default function TemplatesPage() {
  const [rows, setRows] = useState<VoucherTemplateRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setLoading(true);
    enterpriseApi
      .templates()
      .then((res) => setRows(res.items || []))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  }, []);

  const preview = (row: VoucherTemplateRow) => {
    Modal.info({
      title: `${row.category} · ${row.name}`,
      content: (
        <div>
          <div style={{ marginBottom: 8, color: '#86909c' }}>
            摘要模板：{row.summary_template || '（账无忧未提供）'}
          </div>
          <pre style={{ maxHeight: 320, overflow: 'auto', fontSize: 12 }}>
            {JSON.stringify(row.entries || [], null, 2)}
          </pre>
          {(!row.entries || row.entries.length === 0) && (
            <Alert
              type="warning"
              content="该模板的分录规则没能从账无忧取得（编辑弹层为空壳），当前只有名称与类别。"
            />
          )}
        </div>
      ),
    });
  };

  const columns = [
    { title: '类别', dataIndex: 'category', width: 120 },
    { title: '模板名称', dataIndex: 'name' },
    {
      title: '分录',
      dataIndex: 'entries',
      width: 100,
      render: (entries: any[]) =>
        entries && entries.length ? (
          <Tag color="green">{entries.length} 条</Tag>
        ) : (
          <Tag color="orange">待补</Tag>
        ),
    },
    { title: '版本', dataIndex: 'version', width: 80 },
    {
      title: '状态',
      dataIndex: 'enabled',
      width: 90,
      render: (enabled: boolean) =>
        enabled ? <Tag color="arcoblue">启用</Tag> : <Tag>停用</Tag>,
    },
    {
      title: '操作',
      width: 100,
      render: (_: unknown, row: VoucherTemplateRow) => (
        <a onClick={() => preview(row)}>查看分录</a>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>凭证模板</Typography.Title>
      <Typography.Text type="secondary">
        来自账无忧「设置 → 凭证模版」的 18 个模板。分录规则可在此查看，
        目前采购/费用类规则尚未取到。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}
      <Card style={{ marginTop: 12 }}>
        <Space direction="vertical" style={{ width: '100%' }}>
          <Table
            rowKey="id"
            loading={loading}
            columns={columns as any}
            data={rows}
            pagination={false}
          />
        </Space>
      </Card>
    </div>
  );
}
