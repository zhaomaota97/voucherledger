import React, { useEffect, useState } from 'react';
import { Button, Card, Message, Table, Tag, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';

/** 对应金蝶「设置 → 明细科目转核算项目」 */
export default function SubjectToAuxPage() {
  const { accounts } = useEnterprise() as any;
  const [converted, setConverted] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    enterpriseApi
      .setting('subject-to-aux')
      .then((res: any) => Array.isArray(res.value) && setConverted(res.value))
      .catch(() => undefined);
  }, []);

  const details = (accounts || []).filter((a: any) => String(a.code || '').length > 4);

  const convert = async (code: string) => {
    const next = Array.from(new Set([...converted, code]));
    setConverted(next);
    try {
      await enterpriseApi.saveSetting('subject-to-aux', next);
      Message.success(`已将 ${code} 标记为核算项目`);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>明细科目转核算项目</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 明细科目转核算项目」。把明细科目升级为「科目 + 辅助核算」形式，便于按客户/供应商统计。
      </Typography.Text>
      <Card style={{ marginTop: 12 }}>
        <Table
          rowKey="code"
          pagination={{ pageSize: 20 }}
          loading={loading}
          data={details}
          columns={[
            { title: '科目编码', dataIndex: 'code', width: 160 },
            { title: '科目名称', dataIndex: 'name' },
            {
              title: '状态',
              dataIndex: 'code',
              width: 140,
              render: (code: string) =>
                converted.includes(code) ? <Tag color="green">已转核算项目</Tag> : <Tag>明细科目</Tag>,
            },
            {
              title: '操作',
              width: 120,
              render: (_: any, row: any) =>
                converted.includes(row.code) ? (
                  <span style={{ color: '#c9cdd4' }}>—</span>
                ) : (
                  <a onClick={() => convert(row.code)}>转为核算项目</a>
                ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
