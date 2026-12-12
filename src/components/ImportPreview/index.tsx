import React from 'react';
import { Alert, Button, Modal, Space, Table, Tag, Typography } from '@arco-design/web-react';
import type { ImportPlan } from '@/bookkeeping/importPlan';
import { formatMoney } from '@/bookkeeping/utils';

const { Text } = Typography;

/** 导入预览：先把「会新增什么、会生成什么」摆给会计看，确认后才落库 */
export function ImportPreviewModal({
  plan,
  onConfirm,
  onCancel,
  asPage = false,
}: {
  plan: ImportPlan | null;
  onConfirm: () => void;
  onCancel: () => void;
  asPage?: boolean;
}) {
  if (!plan) return null;

  const body = (
    <>
      <div style={{ display: 'flex', gap: 24, marginBottom: 16 }}>
        <div>
          <Text type="secondary">文件</Text>
          <div style={{ fontWeight: 600 }}>{plan.fileName}</div>
        </div>
        <div>
          <Text type="secondary">新增发票</Text>
          <div style={{ fontWeight: 600 }}>{plan.fresh.length} 张</div>
        </div>
        <div>
          <Text type="secondary">价税合计</Text>
          <div style={{ fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
            {formatMoney(plan.totalAmount)}
          </div>
        </div>
        <div>
          <Text type="secondary">将生成凭证</Text>
          <div style={{ fontWeight: 600 }}>{plan.vouchers.length} 张</div>
        </div>
        {plan.duplicates > 0 && (
          <div>
            <Text type="secondary">已存在跳过</Text>
            <div style={{ fontWeight: 600, color: '#ff7d00' }}>{plan.duplicates} 张</div>
          </div>
        )}
      </div>

      {plan.empty ? (
        <Alert type="warning" content="文件里的发票号都已导入过，没有新增数据。" />
      ) : (
        <>
          {plan.needsReview.length > 0 && (
            <Alert
              style={{ marginBottom: 12 }}
              type="info"
              content={`${plan.needsReview.length} 张发票没有命中凭证模板，导入后会停在「需确认」，不会自动生成凭证。`}
            />
          )}

          <Text type="secondary" style={{ fontSize: 12 }}>按模板分组</Text>
          <Table
            style={{ marginTop: 6, marginBottom: 14 }}
            rowKey="template"
            size="small"
            pagination={false}
            data={plan.byTemplate}
            columns={[
              {
                title: '凭证模板',
                dataIndex: 'template',
                render: (template: string) =>
                  template.startsWith('待确认') ? <Tag color="orange">{template}</Tag> : template,
              },
              { title: '发票数', dataIndex: 'count', width: 100, align: 'right' as const },
              {
                title: '价税合计',
                dataIndex: 'total',
                width: 150,
                align: 'right' as const,
                render: (total: number) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(total)}</span>,
              },
            ]}
          />

          <Text type="secondary" style={{ fontSize: 12 }}>前 10 张明细</Text>
          <Table
            style={{ marginTop: 6 }}
            rowKey="id"
            size="small"
            pagination={false}
            data={plan.fresh.slice(0, 10)}
            columns={[
              { title: '发票号', dataIndex: 'number', width: 220 },
              { title: '对方单位', dataIndex: 'counterparty', ellipsis: true },
              {
                title: '方向',
                dataIndex: 'direction',
                width: 70,
                render: (direction: string) => (direction === 'output' ? '销项' : '进项'),
              },
              {
                title: '价税合计',
                dataIndex: 'total',
                width: 130,
                align: 'right' as const,
                render: (total: number) => <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(total)}</span>,
              },
            ]}
          />
          {plan.fresh.length > 10 && (
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                …还有 {plan.fresh.length - 10} 张，导入后可在列表里查看
              </Text>
            </div>
          )}
        </>
      )}

      <div style={{ marginTop: 12 }}>
        <Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            确认后发票与凭证会立即写入台账；重复导入同一文件不会产生重复数据。
          </Text>
        </Space>
      </div>
    </>
  );

  if (asPage) {
    return (
      <div style={{ background: 'var(--color-bg-2)', border: '1px solid #e5e6eb' }}>
        <div style={{ padding: '10px 14px', borderBottom: '1px solid #e5e6eb', fontWeight: 600 }}>
          导入预览 · {plan.fileName}
        </div>
        <div style={{ padding: 14 }}>{body}</div>
        <div style={{ padding: '10px 14px', borderTop: '1px solid #e5e6eb', textAlign: 'right' }}>
          <Space>
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" disabled={plan.empty} onClick={onConfirm}>
              确认导入 {plan.fresh.length} 张发票
            </Button>
          </Space>
        </div>
      </div>
    );
  }

  return (
    <Modal
      visible
      title="导入预览"
      style={{ width: 820 }}
      onCancel={onCancel}
      onOk={onConfirm}
      okText={`确认导入 ${plan.fresh.length} 张发票`}
      cancelText="取消"
      okButtonProps={{ disabled: plan.empty }}
    >
      {body}
    </Modal>
  );
}
