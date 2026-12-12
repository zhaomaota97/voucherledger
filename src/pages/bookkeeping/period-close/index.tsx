import React, { useMemo, useState } from 'react';
import { Alert, Button, Card, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { useHistory } from 'react-router-dom';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { buildClosingPlan, buildClosingVouchers } from '@/bookkeeping/closing';
import { enterpriseApi } from '@/utils/apiClient';

/**
 * 结账（期末结转）——逆向自金蝶「结账」页：
 *  期末结转 2026年第11期 · 共录入凭证 N 张 · 测算金额
 *  结转项目列表（各项目金额 + 生成凭证）
 *  风险检测 ·（无「反结账」，误操作走「误操作还原」）
 */
export default function PeriodClosePage() {
  const { period, data, allData, enterprise, accounts, updateAllData, log } = useEnterprise() as any;
  const history = useHistory();
  const [closed, setClosed] = React.useState<string[]>([]);
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const [computedAt, setComputedAt] = React.useState<number>(Date.now());

  const load = () => {
    setLoading(true);
    enterpriseApi
      .periodStatus()
      .then((res: any) => setClosed(res.closed || []))
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  React.useEffect(load, []);

  const current = (period?.key || '').replace('-', '');
  const periodKey = period?.key || '';
  const vouchers = (data?.vouchers || []) as any[];
  const plan = useMemo(() => {
    try {
      return buildClosingPlan(vouchers, accounts, { opening: [], periodKey });
    } catch {
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [vouchers, accounts, periodKey, computedAt]);

  const amountOf = (step: any) => {
    const lines = step?.lines || [];
    return lines.reduce((sum: number, l: any) => sum + (Number(l.debit) || 0), 0) / 2;
  };

  const doClose = async () => {
    try {
      await enterpriseApi.closePeriod(current);
      Message.success(`已结账 ${current}`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const restore = async (p: string) => {
    try {
      await enterpriseApi.unclosePeriod(p);
      Message.success(`已还原 ${p} 的结账状态`);
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const generate = () => {
    const created = buildClosingVouchers(vouchers, plan);
    if (!created.length) {
      Message.warning('没有可生成的结转凭证（金额为 0）');
      return;
    }
    updateAllData((cur: any) => {
      const list = (cur.vouchers || []).filter((v: any) => v.source !== 'closing');
      return { ...cur, vouchers: [...list, ...created] };
    });
    log?.('生成结转凭证', `${periodKey} · ${created.length} 张`);
    Message.success(`已生成 ${created.length} 张结转凭证`);
    setComputedAt(Date.now());
  };

  const m = (v: number) => (v ? v.toLocaleString('zh-CN', { minimumFractionDigits: 2 }) : '');

  return (
    <div style={{ padding: 20 }}>
      {error && <Alert type="error" content={error} style={{ marginBottom: 12 }} />}

      <Card
        title={
          <Space>
            <span>期末结转</span>
            <Tag color="arcoblue">{period?.label || current}</Tag>
            <Typography.Text type="secondary">共录入凭证 {vouchers.length} 张</Typography.Text>
          </Space>
        }
        extra={
          <Space>
            <Button onClick={() => setComputedAt(Date.now())}>测算金额</Button>
            <Button type="primary" onClick={generate}>
              生成结转凭证
            </Button>
            <Button onClick={doClose} disabled={closed.includes(current)}>
              {closed.includes(current) ? '已结账' : '结账'}
            </Button>
          </Space>
        }
      >
        <Table
          rowKey="key"
          pagination={false}
          size="small"
          data={plan.map((step: any) => ({ ...step, amount: amountOf(step) }))}
          columns={[
            { title: '结转项目', dataIndex: 'title' },
            {
              title: '金额',
              dataIndex: 'amount',
              width: 160,
              align: 'right',
              render: (v: number) => (v ? `¥${m(v)}` : '—'),
            },
            {
              title: '说明',
              dataIndex: 'step',
              width: 220,
              render: (step: number, row: any) => (
                <span style={{ color: '#86909c' }}>
                  {row.debitName} → {row.creditName}
                </span>
              ),
            },
            {
              title: '操作',
              width: 120,
              render: (_: any, row: any) => (
                <a onClick={generate} style={{ opacity: row.amount ? 1 : 0.4 }}>
                  生成凭证
                </a>
              ),
            },
          ]}
          footer={() => (
            <Space>
              <Button size="small" onClick={() => Message.info('「新增期末结转」支持自定义结转项目（下次迭代）')}>
                新增期末结转
              </Button>
            </Space>
          )}
        />
      </Card>

      <Card style={{ marginTop: 16 }} title="风险检测">
        <Space size="large">
          <Typography.Text style={{ fontSize: 22, fontWeight: 600, color: '#00b42a' }}>100 分</Typography.Text>
          <Typography.Text type="secondary">检测一下，财税无忧！</Typography.Text>
          <Button onClick={() => history.push('/bookkeeping/inspection')}>立即检测</Button>
        </Space>
      </Card>

      <Card style={{ marginTop: 16 }} title="温馨提示">
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          依据《会计软件基本功能和服务规范》（财会〔2024〕12 号）：
        </Typography.Paragraph>
        <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
          1. 财务软件不可使用【反结账】；2. 如误操作【结账】，可通过【结账】-【误操作还原】处理。
        </Typography.Paragraph>
        <Space>
          {closed.length === 0 && <Tag>暂无可还原的期间</Tag>}
          {closed.slice(-1).map((p) => (
            <Button key={p} size="small" onClick={() => restore(p)}>
              误操作还原（{p}）
            </Button>
          ))}
          <Button size="small" onClick={load} loading={loading}>
            刷新
          </Button>
        </Space>
      </Card>
    </div>
  );
}
