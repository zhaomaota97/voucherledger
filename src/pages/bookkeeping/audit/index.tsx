import React, { useMemo, useState } from 'react';
import { Button, Card, Input, Message, Select, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDownload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { downloadCsv } from '@/bookkeeping/export';

const { Title, Text } = Typography;

/** 操作留痕：谁在什么时候做了什么，用于事后追溯与检查 */
export default function AuditPage() {
  const { audit, enterprises } = useEnterprise();
  const [keyword, setKeyword] = useState('');
  const [scopeId, setScopeId] = useState<string>('all');

  const rows = useMemo(() => {
    const text = keyword.trim();
    return audit.filter((entry) => {
      const matchScope = scopeId === 'all' || entry.enterpriseId === scopeId;
      const matchText =
        !text ||
        entry.action.includes(text) ||
        (entry.detail || '').includes(text) ||
        (entry.enterpriseName || '').includes(text);
      return matchScope && matchText;
    });
  }, [audit, keyword, scopeId]);

  const exportCsv = () => {
    if (!rows.length) {
      Message.info('没有可导出的记录');
      return;
    }
    downloadCsv(
      '操作日志.csv',
      ['时间', '客户', '动作', '细节'],
      rows.map((entry) => [
        new Date(entry.at).toLocaleString('zh-CN'),
        entry.enterpriseName || '',
        entry.action,
        entry.detail || '',
      ])
    );
    Message.success(`已导出 ${rows.length} 条记录`);
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              操作日志
            </Title>
            <Text type="secondary">
              记录新建客户、导入发票、结账、反结账、批量操作、期初与科目表修改等关键动作，最多保留最近 500 条。
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                共 {audit.length} 条记录
              </Text>
            </div>
          </div>
          <Space>
            <Button icon={<IconDownload />} onClick={exportCsv}>
              导出日志
            </Button>
          </Space>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
          <Select
            style={{ width: 220 }}
            value={scopeId}
            onChange={setScopeId}
            options={[
              { label: '全部客户', value: 'all' },
              ...enterprises.map((item) => ({ label: item.name, value: item.id })),
            ]}
          />
          <Input
            style={{ width: 260 }}
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索动作 / 细节 / 客户"
            allowClear
          />
        </div>

        <Table
          rowKey="id"
          size="small"
          pagination={{ pageSize: 20, sizeCanChange: false }}
          data={rows}
          columns={[
            {
              title: '时间',
              dataIndex: 'at',
              width: 190,
              render: (at: string) => new Date(at).toLocaleString('zh-CN'),
            },
            {
              title: '客户',
              dataIndex: 'enterpriseName',
              width: 220,
              render: (name?: string) => name || <Text type="secondary">—</Text>,
            },
            {
              title: '动作',
              dataIndex: 'action',
              width: 160,
              render: (action: string) => <Tag color="arcoblue">{action}</Tag>,
            },
            { title: '细节', dataIndex: 'detail' },
          ]}
        />
      </Card>
    </>
  );
}
