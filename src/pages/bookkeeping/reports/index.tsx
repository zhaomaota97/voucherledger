import React, { useState } from 'react';
import { Card, Table, Tabs, Typography } from '@arco-design/web-react';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { reportData } from '@/bookkeeping/mockData';
import { formatMoney } from '@/bookkeeping/utils';

const { Title, Text } = Typography;
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

export default function ReportsPage() {
  const { enterprise } = useEnterprise();
  const [tab, setTab] = useState('balance');
  const { balanceSheet, income, cashFlow, trialBalance, bankLedger, expenseLedger } = reportData;

  const moneyColumn = (title: string, dataIndex: string) => ({
    title,
    dataIndex,
    align: 'right' as const,
    render: (value: number) => value === 0 ? '' : formatMoney(value),
  });

  return (
    <Card>
      <div style={{ marginBottom: 16 }}>
        <Title heading={5} style={{ margin: 0 }}>账簿报表</Title>
        <Text type="secondary">{enterprise.name} · {enterprise.period} · 单位：元</Text>
      </div>
      <Tabs activeTab={tab} onChange={setTab}>
        <Tabs.TabPane key="balance" title="资产负债表">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 24 }}>
            <div>
              <Text bold>资产</Text>
              <Table rowKey="code" pagination={false} size="small" style={{ marginTop: 8 }} data={balanceSheet.assets} columns={[
                { title: '科目', render: (_: unknown, item) => `${item.code} ${item.name}` },
                moneyColumn('期末余额', 'ending'),
              ]} />
              <div style={{ marginTop: 10, textAlign: 'right' }}><Text bold>资产总计：{formatMoney(sum(balanceSheet.assets.map((item) => item.ending)))}</Text></div>
            </div>
            <div>
              <Text bold>负债和所有者权益</Text>
              <Table rowKey="code" pagination={false} size="small" style={{ marginTop: 8 }} data={[...balanceSheet.liabilities, ...balanceSheet.equity]} columns={[
                { title: '科目', render: (_: unknown, item) => `${item.code} ${item.name}` },
                moneyColumn('期末余额', 'ending'),
              ]} />
              <div style={{ marginTop: 10, textAlign: 'right' }}><Text bold>总计：{formatMoney(sum(balanceSheet.liabilities.map((item) => item.ending)) + sum(balanceSheet.equity.map((item) => item.ending)))}</Text></div>
            </div>
          </div>
        </Tabs.TabPane>
        <Tabs.TabPane key="income" title="利润表">
          <Table rowKey="code" pagination={false} size="small" data={income} columns={[
            { title: '项目', render: (_: unknown, item) => `${item.code} ${item.name}` },
            moneyColumn('本月金额', 'current'),
            moneyColumn('本年累计', 'ytd'),
          ]} />
        </Tabs.TabPane>
        <Tabs.TabPane key="cash" title="现金流量表">
          <Table rowKey="name" pagination={false} size="small" data={cashFlow} columns={[
            { title: '项目', dataIndex: 'name', render: (value: string, item) => <span style={{ paddingLeft: item.indent * 16 }}>{value}</span> },
            { title: '本月金额', dataIndex: 'current', align: 'right' as const, render: (value: number) => value < 0 ? `(${formatMoney(Math.abs(value))})` : formatMoney(value) },
            { title: '本年累计', dataIndex: 'ytd', align: 'right' as const, render: (value: number) => value < 0 ? `(${formatMoney(Math.abs(value))})` : formatMoney(value) },
          ]} />
        </Tabs.TabPane>
        <Tabs.TabPane key="trial" title="科目余额表">
          <Table rowKey="code" pagination={false} size="small" scroll={{ x: 760 }} data={trialBalance} columns={[
            { title: '会计科目', render: (_: unknown, item) => `${item.code} ${item.name}` },
            moneyColumn('期初借方', 'openingDebit'), moneyColumn('期初贷方', 'openingCredit'),
            moneyColumn('本期借方', 'debit'), moneyColumn('本期贷方', 'credit'),
            moneyColumn('期末借方', 'endingDebit'), moneyColumn('期末贷方', 'endingCredit'),
          ]} />
        </Tabs.TabPane>
        <Tabs.TabPane key="general" title="总账">
          <Text type="secondary">会计科目：1002 银行存款</Text>
          <Table rowKey={(row) => `${row.date}-${row.voucher}`} pagination={false} size="small" style={{ marginTop: 10 }} data={bankLedger} columns={[
            { title: '日期', dataIndex: 'date' }, { title: '凭证号', dataIndex: 'voucher' }, { title: '摘要', dataIndex: 'summary' },
            moneyColumn('借方', 'debit'), moneyColumn('贷方', 'credit'), moneyColumn('余额', 'balance'),
          ]} />
        </Tabs.TabPane>
        <Tabs.TabPane key="detail" title="明细账">
          <Text type="secondary">会计科目：660203 管理费用—云服务费</Text>
          <Table rowKey={(row) => `${row.date}-${row.voucher}`} pagination={false} size="small" style={{ marginTop: 10 }} data={expenseLedger} columns={[
            { title: '日期', dataIndex: 'date' }, { title: '凭证号', dataIndex: 'voucher' }, { title: '摘要', dataIndex: 'summary' },
            moneyColumn('借方', 'debit'), moneyColumn('贷方', 'credit'), moneyColumn('余额', 'balance'),
          ]} />
        </Tabs.TabPane>
      </Tabs>
    </Card>
  );
}
