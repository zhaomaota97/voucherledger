import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Input, InputNumber, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { useQueryPeriod } from '@/bookkeeping/period-scope';
import PeriodPicker from '@/components/PeriodPicker';
import {
  PayrollRow,
  buildPayrollAccrual,
  buildPayrollPayment,
  payrollEmptyRow,
  payrollGross,
  payrollNet,
  payrollTotals,
} from '@/bookkeeping/payroll';

const { Title, Text } = Typography;

const money = (v: number) =>
  (Number(v) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SETTING_KEY = 'payroll';

export default function PayrollPage() {
  const { data, accounts, updateData, log, locked } = useEnterprise() as any;
  const periodKey = useQueryPeriod() || '2026-11';
  const [rows, setRows] = useState<PayrollRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [allPeriods, setAllPeriods] = useState<Record<string, PayrollRow[]>>({});

  const load = () => {
    setLoading(true);
    enterpriseApi
      .setting(SETTING_KEY)
      .then((res: any) => {
        const stored = (res?.value || {}) as Record<string, PayrollRow[]>;
        setAllPeriods(stored);
        setRows(stored[periodKey]?.length ? stored[periodKey] : [payrollEmptyRow()]);
      })
      .catch(() => setRows([payrollEmptyRow()]))
      .finally(() => setLoading(false));
  };

  useEffect(load, [periodKey]);

  const totals = useMemo(() => payrollTotals(rows), [rows]);

  const patch = (index: number, key: keyof PayrollRow, value: any) => {
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
  };

  const save = async () => {
    setSaving(true);
    try {
      const next = { ...allPeriods, [periodKey]: rows };
      await enterpriseApi.saveSetting(SETTING_KEY, next);
      setAllPeriods(next);
      Message.success('工资表已保存');
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  };

  const existing = useMemo(() => {
    const list = (data?.vouchers || []).filter((v: any) => String(v.date || '').startsWith(periodKey));
    const accrual = list.find((v: any) => v.templateName === '工资计提');
    const payment = list.find((v: any) => v.templateName === '工资发放');
    return { accrual, payment };
  }, [data?.vouchers, periodKey]);

  const create = async (kind: 'accrual' | 'payment') => {
    if (locked) {
      Message.warning('期间已结账，不能新增凭证');
      return;
    }
    if (totals.gross <= 0) {
      Message.warning('请先填写工资数据');
      return;
    }
    if (kind === 'accrual' && existing.accrual) {
      Message.warning(`本月已生成计提凭证 ${existing.accrual.number}，如需重做请先删除该凭证`);
      return;
    }
    if (kind === 'payment' && existing.payment) {
      Message.warning(`本月已生成发放凭证 ${existing.payment.number}，如需重做请先删除该凭证`);
      return;
    }
    const options = { periodKey, accounts, vouchers: data?.vouchers || [] };
    const voucher =
      kind === 'accrual' ? buildPayrollAccrual(rows, options) : buildPayrollPayment(rows, options);
    if (!voucher) return;
    updateData((cur: any) => ({ ...cur, vouchers: [...cur.vouchers, voucher] }));
    log?.(kind === 'accrual' ? '计提工资' : '发放工资', `${voucher.number} 应发 ${money(totals.gross)} / 实发 ${money(totals.net)}`);
    Message.success(`已生成${kind === 'accrual' ? '计提' : '发放'}凭证 ${voucher.number}`);
  };

  const columns = [
    { title: '姓名', dataIndex: 'name', width: 120, render: (_: any, __: any, i: number) => (
      <Input size="small" value={rows[i].name} onChange={(v) => patch(i, 'name', v)} placeholder="员工姓名" />
    ) },
    { title: '基本工资', dataIndex: 'base', width: 120, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].base} onChange={(v) => patch(i, 'base', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '奖金/绩效', dataIndex: 'bonus', width: 120, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].bonus} onChange={(v) => patch(i, 'bonus', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '其他应发', dataIndex: 'other', width: 110, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].other} onChange={(v) => patch(i, 'other', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '应发合计', width: 110, align: 'right' as const, render: (_: any, __: any, i: number) => <b>{money(payrollGross(rows[i]))}</b> },
    { title: '社保', dataIndex: 'social', width: 100, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].social} onChange={(v) => patch(i, 'social', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '公积金', dataIndex: 'fund', width: 100, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].fund} onChange={(v) => patch(i, 'fund', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '个税', dataIndex: 'tax', width: 100, align: 'right' as const, render: (_: any, __: any, i: number) => (
      <InputNumber size="small" value={rows[i].tax} onChange={(v) => patch(i, 'tax', Number(v) || 0)} style={{ width: '100%' }} />
    ) },
    { title: '实发合计', width: 110, align: 'right' as const, render: (_: any, __: any, i: number) => <b>{money(payrollNet(rows[i]))}</b> },
    {
      title: '操作',
      width: 70,
      render: (_: any, __: any, i: number) => (
        <a style={{ color: '#f53f3f' }} onClick={() => setRows(rows.filter((_, idx) => idx !== i))}>
          <IconDelete />
        </a>
      ),
    },
  ];

  return (
    <div style={{ padding: 12 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              工资表
            </Title>
            <Text type="secondary" style={{ fontSize: 12 }}>
              按员工维护当月工资，可一键生成计提与发放凭证。
            </Text>
          </div>
          <Space>
            <PeriodPicker />
            <Button onClick={load} loading={loading}>
              刷新
            </Button>
            <Button type="primary" onClick={save} loading={saving} disabled={locked}>
              保存工资表
            </Button>
            <Button onClick={() => create('accrual')} disabled={locked}>
              生成计提凭证
            </Button>
            <Button onClick={() => create('payment')} disabled={locked}>
              生成发放凭证
            </Button>
          </Space>
        </div>

        {existing.accrual || existing.payment ? (
          <Alert
            style={{ marginBottom: 12 }}
            type="info"
            content={
              <span>
                本月已生成：
                {existing.accrual && <Tag style={{ marginLeft: 6 }}>计提 {existing.accrual.number}</Tag>}
                {existing.payment && <Tag style={{ marginLeft: 6 }}>发放 {existing.payment.number}</Tag>}
              </span>
            }
          />
        ) : null}

        <Table
          rowKey="id"
          size="small"
          pagination={false}
          data={rows}
          columns={columns as any}
          scroll={{ x: 1100 }}
          summary={() => (
            <Table.Summary.Row>
              <Table.Summary.Cell>
                <b>合计</b>
              </Table.Summary.Cell>
              <Table.Summary.Cell><span style={{ display: 'inline-block', width: 260 }} /></Table.Summary.Cell>
              <Table.Summary.Cell>
                <b>{money(totals.gross)}</b>
              </Table.Summary.Cell>
              <Table.Summary.Cell>{money(totals.social)}</Table.Summary.Cell>
              <Table.Summary.Cell>{money(totals.fund)}</Table.Summary.Cell>
              <Table.Summary.Cell>{money(totals.tax)}</Table.Summary.Cell>
              <Table.Summary.Cell>
                <b>{money(totals.net)}</b>
              </Table.Summary.Cell>
              <Table.Summary.Cell />
            </Table.Summary.Row>
          )}
        />

        <Button
          style={{ marginTop: 12 }}
          icon={<IconPlus />}
          onClick={() => setRows([...rows, payrollEmptyRow()])}
          disabled={locked}
        >
          新增员工
        </Button>
      </Card>
    </div>
  );
}
