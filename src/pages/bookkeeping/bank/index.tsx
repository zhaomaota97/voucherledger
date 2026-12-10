import React, { useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Grid, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconRefresh, IconUpload } from '@arco-design/web-react/icon';
import readXlsxFile from 'read-excel-file/browser';
import { useEnterprise } from '@/bookkeeping/enterprise';
import {
  matchBankTransactions,
  parseBankStatement,
  type BankMatchResult,
  type BankTxn,
} from '@/bookkeeping/bankStatement';
import { splitCsv, type Cell } from '@/bookkeeping/invoiceRows';
import { computeTrialBalance, aggregateTrialByLevel } from '@/bookkeeping/statements';
import { formatMoney } from '@/bookkeeping/utils';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

const money = (value: number | undefined) =>
  typeof value === 'number' ? <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(value)}</span> : '—';

async function readTable(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return splitCsv(await file.text());
  return (await readXlsxFile(file)) as unknown as Cell[][];
}

export default function BankPage() {
  const { enterprise, data, opening } = useEnterprise();
  const [txns, setTxns] = useState<BankTxn[]>([]);
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const vouchers = data.vouchers;

  /** 账面银行存款期末余额（按科目级次汇总后取 1002 / 1012） */
  const bookBankBalance = useMemo(() => {
    const trial = aggregateTrialByLevel(
      computeTrialBalance(vouchers, opening),
      1
    );
    const sum = trial
      .filter((row) => row.code.startsWith('1002') || row.code.startsWith('1012'))
      .reduce((total, row) => total + row.endingDebit - row.endingCredit, 0);
    return Math.round(sum * 100) / 100;
  }, [vouchers, opening]);

  const result: BankMatchResult | null = useMemo(() => {
    if (!txns.length) return null;
    return matchBankTransactions(txns, vouchers);
  }, [txns, vouchers]);

  const gap =
    result && typeof result.endingBalance === 'number'
      ? Math.round((result.endingBalance - bookBankBalance) * 100) / 100
      : undefined;

  const upload = async (file: File) => {
    setLoading(true);
    try {
      const rows = await readTable(file);
      const parsed = parseBankStatement(rows);
      setTxns(parsed);
      setFileName(file.name);
      Message.success(`已读入 ${parsed.length} 笔流水`);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '解析失败，请检查文件格式');
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              银行对账
            </Title>
            <Text type="secondary">
              导入银行流水，自动与本期凭证按「金额 + 收付方向 + 对方单位」配对，找出两边对不上的记录。
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period}
                {fileName ? ` · ${fileName}` : ''}
              </Text>
            </div>
          </div>
          <Space>
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
                event.target.value = '';
              }}
            />
            <Button icon={<IconUpload />} loading={loading} type="primary" onClick={() => fileRef.current?.click()}>
              导入银行流水
            </Button>
            {txns.length > 0 && (
              <Button
                icon={<IconRefresh />}
                onClick={() => {
                  setTxns([]);
                  setFileName('');
                }}
              >
                清空
              </Button>
            )}
          </Space>
        </div>
      </Card>

      {!result && (
        <Card style={{ marginTop: 16 }}>
          <Text type="secondary">
            支持的格式：银行导出的 Excel / CSV，需包含「交易时间 / 转入金额 / 转出金额 / 对方单位」等列；
            首行有 <Text code>[HISTORYDETAIL]</Text> 之类的节标记也能识别。
          </Text>
        </Card>
      )}

      {result && (
        <>
          <Row gutter={16} style={{ marginTop: 16 }}>
            <Col span={6}>
              <Card>
                <Text type="secondary">流水笔数</Text>
                <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>{txns.length}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">收入合计</Text>
                <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>{money(result.totalIn)}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">支出合计</Text>
                <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>{money(result.totalOut)}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">流水期末余额</Text>
                <div style={{ fontSize: 22, fontWeight: 600, marginTop: 6 }}>{money(result.endingBalance)}</div>
              </Card>
            </Col>
          </Row>

          <Card style={{ marginTop: 16 }}>
            <Space size={24} wrap>
              <span>
                <Text type="secondary">流水期末余额 </Text>
                <Text bold>{money(result.endingBalance)}</Text>
              </span>
              <span>
                <Text type="secondary">账面银行存款 </Text>
                <Text bold>{money(bookBankBalance)}</Text>
              </span>
              <span>
                <Text type="secondary">差异 </Text>
                <Text bold style={{ color: gap === 0 ? '#00b42a' : '#f53f3f' }}>
                  {money(gap)}
                </Text>
              </span>
              <Tag color={gap === 0 ? 'green' : 'red'}>{gap === 0 ? '账实相符' : '存在未达账项'}</Tag>
            </Space>
          </Card>

          {result.bankOnly.length > 0 && (
            <Alert
              style={{ marginTop: 16 }}
              type="warning"
              content={`${result.bankOnly.length} 笔流水在账上找不到对应凭证（可能漏记），建议补记凭证。`}
            />
          )}
          {result.bookOnly.length > 0 && (
            <Alert
              style={{ marginTop: 16 }}
              type="info"
              content={`${result.bookOnly.length} 张凭证在流水里找不到对应记录（可能尚未收付或跨月），请核对。`}
            />
          )}

          <Card style={{ marginTop: 16 }}>
            <Title heading={6} style={{ marginTop: 0 }}>
              已配对（{result.matched.length}）
            </Title>
            <Table
              rowKey="id"
              size="small"
              pagination={{ pageSize: 10, sizeCanChange: false, showTotal: true }}
              data={result.matched}
              columns={[
                { title: '日期', dataIndex: 'date', width: 110 },
                {
                  title: '收/付',
                  dataIndex: 'direction',
                  width: 80,
                  render: (direction: string) =>
                    direction === 'in' ? <Tag color="green">收入</Tag> : <Tag color="orange">支出</Tag>,
                },
                { title: '对方单位', dataIndex: 'counterparty', ellipsis: true },
                {
                  title: '金额',
                  dataIndex: 'amount',
                  width: 130,
                  align: 'right' as const,
                  render: (amount: number) => money(amount),
                },
                { title: '凭证号', dataIndex: 'voucherNumber', width: 150 },
                {
                  title: '配对依据',
                  dataIndex: 'matchType',
                  width: 100,
                  render: (type: string) => (type === 'counterparty' ? '对方单位' : '金额'),
                },
              ]}
            />
          </Card>

          {result.bankOnly.length > 0 && (
            <Card style={{ marginTop: 16 }}>
              <Title heading={6} style={{ marginTop: 0 }}>
                银行有、账上无（{result.bankOnly.length}）
              </Title>
              <Table
                rowKey="id"
                size="small"
                pagination={{ pageSize: 10, sizeCanChange: false, showTotal: true }}
                data={result.bankOnly}
                columns={[
                  { title: '日期', dataIndex: 'date', width: 110 },
                  {
                    title: '收/付',
                    dataIndex: 'direction',
                    width: 80,
                    render: (direction: string) =>
                      direction === 'in' ? <Tag color="green">收入</Tag> : <Tag color="orange">支出</Tag>,
                  },
                  { title: '对方单位', dataIndex: 'counterparty', ellipsis: true },
                  { title: '摘要', dataIndex: 'summary', ellipsis: true },
                  {
                    title: '金额',
                    dataIndex: 'amount',
                    width: 130,
                    align: 'right' as const,
                    render: (amount: number) => money(amount),
                  },
                ]}
              />
            </Card>
          )}

          {result.bookOnly.length > 0 && (
            <Card style={{ marginTop: 16 }}>
              <Title heading={6} style={{ marginTop: 0 }}>
                账上有、银行无（{result.bookOnly.length}）
              </Title>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {result.bookOnly.join('、')}
              </Text>
            </Card>
          )}
        </>
      )}
    </>
  );
}
