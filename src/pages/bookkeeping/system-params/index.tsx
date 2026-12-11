import React from 'react';
import { Card, Descriptions, Space, Tag, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';

/** 对应账簿「设置 → 系统参数」 */
export default function SystemParamsPage() {
  const { enterprise, accounts, data, opening, period } = useEnterprise();
  const vouchers = (data as any).vouchers || [];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>系统参数</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 系统参数」：账套的基础信息与当前数据量。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Descriptions
          column={2}
          labelStyle={{ width: 130 }}
          data={[
            { label: '账套名称', value: enterprise?.name || '-' },
            { label: '纳税人类型', value: enterprise?.taxpayerType === 'small' ? '小规模纳税人' : '一般纳税人' },
            { label: '统一社会信用代码', value: (enterprise as any)?.taxNo || (enterprise as any)?.taxId || '-' },
            { label: '当前期间', value: period?.key || '-' },
            { label: '会计准则', value: '小企业会计准则' },
            { label: '本位币', value: '人民币（RMB）' },
            {
              label: '科目数量',
              value: (
                <Space>
                  <Tag color="arcoblue">{(accounts || []).length}</Tag>
                  <span>个</span>
                </Space>
              ),
            },
            {
              label: '凭证数量',
              value: (
                <Space>
                  <Tag color="arcoblue">{vouchers.length}</Tag>
                  <span>张（当前期间）</span>
                </Space>
              ),
            },
            { label: '期初科目', value: `${(opening || []).length} 个` },
            { label: '凭证字', value: '记' },
          ]}
        />
      </Card>
    </div>
  );
}
