import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Message,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) => (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 账簿查询：数据全部来自服务端 /report/* 接口（逆向自金蝶账簿报表） */
export default function LedgerQueryPage() {
  const { accounts, period } = useEnterprise();
  const [tab, setTab] = useState('trial');
  const [periodKey, setPeriodKey] = useState(((period?.key || '2026-11').replace('-', '')) as string);
  const [level, setLevel] = useState(1);
  const [account, setAccount] = useState('1001');
  const [parent, setParent] = useState('5602');
  const [rows, setRows] = useState<any[]>([]);
  const [columns, setColumns] = useState<any[]>([]);
  const [beginBalance, setBeginBalance] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    setError('');
    const api: any = enterpriseApi as any;
    let p: Promise<any>;
    if (tab === 'trial') p = api.reportTrial(periodKey, level);
    else if (tab === 'general') p = api.reportGeneral(periodKey);
    else if (tab === 'detail') p = api.reportDetail(periodKey, account);
    else p = api.reportMulticolumn(periodKey, parent);
    p.then((res: any) => {
      if (tab === 'detail') {
        setRows(res.rows || []);
        setBeginBalance(res.beginBalance || 0);
      } else if (tab === 'multicolumn') {
        setRows(res.rows || []);
        setColumns(res.columns || []);
      } else {
        setRows(res.rows || []);
      }
    })
      .catch((e: any) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, [tab]);

  const exportCsv = () => {
    if (!rows.length) {
      Message.info('没有可导出的数据');
      return;
    }
    const keys = Object.keys(rows[0]);
    const csv = [keys.join(','), ...rows.map((r) => keys.map((k) => `"${r[k] ?? ''}"`).join(','))].join('\n');
    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `账簿-${tab}-${periodKey}.csv`;
    a.click();
  };

  const trialCols = [
    { title: '科目编码', dataIndex: 'number', width: 140, fixed: 'left' as const },
    { title: '科目名称', dataIndex: 'name', width: 200, fixed: 'left' as const },
    { title: '期初借方', dataIndex: 'beginDebit', align: 'right' as const, render: money },
    { title: '期初贷方', dataIndex: 'beginCredit', align: 'right' as const, render: money },
    { title: '本期借方', dataIndex: 'debit', align: 'right' as const, render: money },
    { title: '本期贷方', dataIndex: 'credit', align: 'right' as const, render: money },
    { title: '本年累计借方', dataIndex: 'ytdDebit', align: 'right' as const, render: money },
    { title: '本年累计贷方', dataIndex: 'ytdCredit', align: 'right' as const, render: money },
    { title: '期末借方', dataIndex: 'endDebit', align: 'right' as const, render: money },
    { title: '期末贷方', dataIndex: 'endCredit', align: 'right' as const, render: money },
  ];

  const generalCols = [
    { title: '科目编码', dataIndex: 'number', width: 140 },
    { title: '科目名称', dataIndex: 'name' },
    { title: '期初方向', dataIndex: 'beginDcType', width: 90 },
    { title: '期初余额', dataIndex: 'beginBalance', align: 'right' as const, render: money },
    { title: '本期借方', dataIndex: 'periodDebit', align: 'right' as const, render: money },
    { title: '本期贷方', dataIndex: 'periodCredit', align: 'right' as const, render: money },
    { title: '本年借方', dataIndex: 'ytdDebit', align: 'right' as const, render: money },
    { title: '本年贷方', dataIndex: 'ytdCredit', align: 'right' as const, render: money },
    { title: '方向', dataIndex: 'dcType', width: 80 },
    { title: '期末余额', dataIndex: 'endBalance', align: 'right' as const, render: money },
  ];

  const detailCols = [
    { title: '日期', dataIndex: 'date', width: 120 },
    { title: '科目', render: (_: any, r: any) => `${r.accountCode} ${r.accountName}` },
    { title: '借方', dataIndex: 'debit', align: 'right' as const, render: money },
    { title: '贷方', dataIndex: 'credit', align: 'right' as const, render: money },
    { title: '方向', dataIndex: 'dcType', width: 80 },
    { title: '余额', dataIndex: 'balance', align: 'right' as const, render: money },
  ];

  const multiCols = useMemo(() => {
    if (tab !== 'multicolumn') return [];
    return [
      { title: '期间', dataIndex: 'period', width: 110, fixed: 'left' as const },
      ...columns.map((c: any) => ({
        title: `${c.code} ${c.name}`,
        dataIndex: c.code,
        align: 'right' as const,
        render: (v: number) => money(v),
      })),
      { title: '合计', dataIndex: 'total', align: 'right' as const, render: money },
    ];
  }, [tab, columns]);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>账簿查询</Typography.Title>
      <Typography.Text type="secondary">
        数据来自服务端 /report 接口（逆向自金蝶「账簿」）：科目余额表、总账、明细账、多栏账。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }}>
        <Space wrap style={{ marginBottom: 12 }}>
          <span>期间：</span>
          <Input value={periodKey} onChange={setPeriodKey} style={{ width: 110 }} placeholder="202611" />
          {tab === 'trial' && (
            <>
              <span>级次：</span>
              <Select value={level} onChange={setLevel} style={{ width: 90 }}>
                <Select.Option value={1}>一级</Select.Option>
                <Select.Option value={2}>明细</Select.Option>
              </Select>
            </>
          )}
          {tab === 'detail' && (
            <>
              <span>科目：</span>
              <Select
                showSearch
                style={{ width: 260 }}
                value={account}
                onChange={setAccount}
                options={(accounts || []).map((a) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
                filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
              />
            </>
          )}
          {tab === 'multicolumn' && (
            <>
              <span>上级科目：</span>
              <Select
                showSearch
                style={{ width: 260 }}
                value={parent}
                onChange={setParent}
                options={(accounts || []).filter((a) => a.code.length === 4).map((a) => ({ label: `${a.code} ${a.name}`, value: a.code }))}
                filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
              />
            </>
          )}
          <Button type="primary" onClick={load} loading={loading}>
            查询
          </Button>
          <Button onClick={exportCsv}>导出 CSV</Button>
          <Tag color="arcoblue">{rows.length} 行</Tag>
        </Space>

        <Tabs activeTab={tab} onChange={setTab}>
          <Tabs.TabPane key="trial" title="科目余额表" />
          <Tabs.TabPane key="general" title="总账" />
          <Tabs.TabPane key="detail" title="明细账" />
          <Tabs.TabPane key="multicolumn" title="多栏账" />
        </Tabs>

        {tab === 'detail' && (
          <div style={{ marginBottom: 8 }}>
            期初余额：<b>{money(beginBalance)}</b>
          </div>
        )}

        <Table
          rowKey={(r: any) => `${r.number || r.period}-${r.accountCode || ''}-${r.date || ''}`}
          loading={loading}
          pagination={{ pageSize: 30 }}
          data={rows}
          scroll={{ x: 'max-content' }}
          columns={(tab === 'trial' ? trialCols : tab === 'general' ? generalCols : tab === 'detail' ? detailCols : multiCols) as any}
        />
      </Card>
    </div>
  );
}
