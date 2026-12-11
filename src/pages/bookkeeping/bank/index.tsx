import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Grid,
  Message,
  Modal,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconRefresh, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import {
  matchBankTransactions,
  parseBankStatement,
  type BankTxn,
} from '@/bookkeeping/bankStatement';
import { readTableFile } from '@/bookkeeping/readTable';
import { computeTrialBalance, aggregateTrialByLevel } from '@/bookkeeping/statements';
import { formatMoney } from '@/bookkeeping/utils';
import { enterpriseApi } from '@/utils/apiClient';

const { Row, Col } = Grid;

interface SettleTemplate {
  name: string;
  direction: 'in' | 'out';
  keywords: string[];
  debitCode: string;
  debitName: string;
  creditCode: string;
  creditName: string;
}

interface Planned {
  txn: BankTxn;
  template?: SettleTemplate;
  debitCode: string;
  debitName: string;
  creditCode: string;
  creditName: string;
}

/** 银行对账：导入流水 → 对账 + 按结算模板生成凭证 */
export default function BankPage() {
  const { data, opening, updateData, log } = useEnterprise() as any;
  const vouchers = data?.vouchers || [];
  const [txns, setTxns] = useState<BankTxn[]>([]);
  const [templates, setTemplates] = useState<SettleTemplate[]>([]);
  const [plan, setPlan] = useState<Planned[] | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const result = useMemo(() => {
    if (!txns.length) return null;
    return matchBankTransactions(txns, vouchers);
  }, [txns, vouchers]);

  const cashBalance = useMemo(() => {
    const trial = aggregateTrialByLevel(computeTrialBalance(vouchers, opening as any), 1);
    return trial
      .filter((row) => String(row.code).startsWith('100'))
      .reduce((sum, row) => sum + (row.endingDebit || 0) - (row.endingCredit || 0), 0);
  }, [vouchers, opening]);

  const loadTemplates = async () => {
    try {
      const res: any = await (enterpriseApi as any).settleTemplates();
      setTemplates(res.items || []);
    } catch {
      setTemplates([]);
    }
  };

  const importFile = async (file?: File | null) => {
    if (!file) return;
    try {
      const parsed = await readTableFile(file);
      const parsedTxns = parseBankStatement(parsed as any);
      if (!parsedTxns.length) {
        Message.warning('没识别到流水，请确认表头（交易日期/收入/支出/摘要）');
        return;
      }
      setTxns(parsedTxns);
      await loadTemplates();
      Message.success(`已导入 ${parsedTxns.length} 条流水`);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const matchTemplate = (txn: BankTxn): SettleTemplate | undefined => {
    const text = `${txn.summary} ${txn.memo} ${txn.counterparty}`;
    return templates.find(
      (tpl) =>
        tpl.direction === txn.direction &&
        (tpl.keywords || []).some((keyword) => keyword && text.includes(keyword))
    );
  };

  const buildPlan = () => {
    if (!txns.length) {
      Message.info('先导入流水');
      return;
    }
    if (!templates.length) {
      Message.warning('还没有结算模板，请先到「基础设置 → 结算模板」配置');
      return;
    }
    const planned: Planned[] = txns
      .filter((txn) => !txn.voucherNumber)
      .map((txn) => {
        const tpl = matchTemplate(txn);
        return {
          txn,
          template: tpl,
          debitCode: tpl?.debitCode || '',
          debitName: tpl?.debitName || '',
          creditCode: tpl?.creditCode || '',
          creditName: tpl?.creditName || '',
        };
      });
    if (!planned.length) {
      Message.info('所有流水都已经生成过凭证');
      return;
    }
    setPlan(planned);
  };

  const confirmGenerate = async () => {
    if (!plan) return;
    const ready = plan.filter((item) => item.template);
    if (!ready.length) {
      Message.warning('没有命中模板的流水，请先补充结算模板');
      return;
    }
    setBusy(true);
    try {
      // 按每条流水的月份分别取号，避免跨月用错期间
      const monthSeed = new Map<string, number>();
      const monthUsed = new Map<string, number>();
      for (const item of ready) {
        const month = String(item.txn.date || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
        if (!monthSeed.has(month)) {
          try {
            const res: any = await enterpriseApi.nextVoucherNumber(month, '记');
            monthSeed.set(month, res.next || 1);
          } catch {
            monthSeed.set(month, vouchers.filter((v: any) => String(v.date || '').startsWith(month)).length + 1);
          }
        }
      }

      const created = ready.map((item) => {
        const month = String(item.txn.date || '').slice(0, 7) || new Date().toISOString().slice(0, 7);
        const tag = month.replace('-', '');
        const seed = monthSeed.get(month) || 1;
        const used = monthUsed.get(month) || 0;
        monthUsed.set(month, used + 1);
        const number = `记-${tag}-${String(seed + used).padStart(3, '0')}`;
        const amount = Math.round(item.txn.amount * 100) / 100;
        return {
          id: `v-${Date.now()}-${number}`,
          number,
          date: item.txn.date,
          summary: (item.txn.summary || item.txn.counterparty || '银行流水').slice(0, 60),
          status: 'draft',
          source: 'manual',
          attachCount: 0,
          entries: [
            {
              id: `${number}-d`,
              summary: item.txn.summary || item.txn.counterparty || '',
              accountCode: item.debitCode,
              accountName: item.debitName,
              debit: amount,
              credit: 0,
            },
            {
              id: `${number}-c`,
              summary: item.txn.summary || item.txn.counterparty || '',
              accountCode: item.creditCode,
              accountName: item.creditName,
              debit: 0,
              credit: amount,
            },
          ],
        };
      });

      updateData((current: any) => ({ ...current, vouchers: [...created, ...current.vouchers] }));

      const generated = new Map(ready.map((item, index) => [item.txn.id, created[index].number]));
      setTxns((cur) =>
        cur.map((txn) => (generated.has(txn.id) ? { ...txn, voucherNumber: generated.get(txn.id) } : txn))
      );
      log?.('流水生成凭证', `${created.length} 张`);
      Message.success(`已生成 ${created.length} 张凭证`);
      setPlan(null);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ padding: 16 }}>
      <Typography.Title heading={5}>银行对账</Typography.Title>
      <Typography.Text type="secondary">
        导入银行流水，自动与本期凭证按「金额 + 收付方向 + 对方单位」配对；也可以按「结算模板」把流水直接生成凭证。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Row gutter={12} align="center">
          <Col span={6}>
            <div style={{ color: '#86909c', fontSize: 12 }}>账面货币资金</div>
            <div style={{ fontSize: 20, fontWeight: 600 }}>{formatMoney(cashBalance)}</div>
          </Col>
          <Col span={10}>
            <Space wrap>
              <input
                ref={fileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                style={{ display: 'none' }}
                onChange={(e) => importFile(e.target.files?.[0])}
              />
              <Button type="primary" icon={<IconUpload />} onClick={() => fileRef.current?.click()}>
                导入银行流水
              </Button>
              <Button icon={<IconRefresh />} onClick={() => setTxns([])} disabled={!txns.length}>
                清空
              </Button>
              <Button onClick={buildPlan} disabled={!txns.length}>
                生成凭证
              </Button>
            </Space>
          </Col>
          <Col span={8}>
            {result && (
              <Space>
                <Tag color={result.bankOnly.length ? 'orange' : 'green'}>
                  流水未入账 {result.bankOnly.length} 笔
                </Tag>
                <Tag color={result.bookOnly.length ? 'orange' : 'green'}>
                  账面未见流水 {result.bookOnly.length} 笔
                </Tag>
              </Space>
            )}
          </Col>
        </Row>
      </Card>

      {result && result.bankOnly.length > 0 && (
        <Alert
          style={{ marginTop: 12 }}
          type="warning"
          content={`${result.bankOnly.length} 笔流水在账上找不到对应凭证（可能漏记），可以点「生成凭证」按结算模板补记。`}
        />
      )}

      <Card style={{ marginTop: 12 }} title={`流水明细（${txns.length} 笔）`}>
        <Table
          rowKey="id"
          size="small"
          pagination={{ pageSize: 15 }}
          data={txns}
          columns={[
            { title: '日期', dataIndex: 'date', width: 110 },
            {
              title: '收/付',
              dataIndex: 'direction',
              width: 70,
              render: (v: string) => (v === 'in' ? <Tag color="green">收</Tag> : <Tag color="red">付</Tag>),
            },
            { title: '金额', dataIndex: 'amount', align: 'right', width: 130, render: (v: number) => formatMoney(v) },
            { title: '对方单位', dataIndex: 'counterparty', ellipsis: true },
            { title: '摘要', dataIndex: 'summary', ellipsis: true },
            {
              title: '凭证',
              dataIndex: 'voucherNumber',
              width: 150,
              render: (v: string) => (v ? <Tag color="green">{v}</Tag> : <Tag>未生成</Tag>),
            },
          ]}
        />
      </Card>

      <Modal
        visible={!!plan}
        title="按结算模板生成凭证"
        onCancel={() => setPlan(null)}
        onOk={confirmGenerate}
        okText={`生成 ${(plan || []).filter((p) => p.template).length} 张凭证`}
        confirmLoading={busy}
        style={{ width: 900 }}
      >
        {(plan || []).some((p) => !p.template) && (
          <Alert
            style={{ marginBottom: 8 }}
            type="warning"
            content={`${(plan || []).filter((p) => !p.template).length} 笔流水没命中结算模板，本次不会生成，可到「设置 → 结算模板」补充关键词。`}
          />
        )}
        <Table
          rowKey={(r: Planned) => r.txn.id}
          size="small"
          pagination={false}
          data={plan || []}
          columns={[
            { title: '日期', render: (_: any, r: Planned) => r.txn.date, width: 100 },
            { title: '摘要', render: (_: any, r: Planned) => r.txn.summary, ellipsis: true },
            {
              title: '金额',
              render: (_: any, r: Planned) => formatMoney(r.txn.amount),
              align: 'right',
              width: 120,
            },
            {
              title: '模板',
              width: 130,
              render: (_: any, r: Planned) =>
                r.template ? <Tag color="arcoblue">{r.template.name}</Tag> : <Tag color="orange">未匹配</Tag>,
            },
            {
              title: '分录',
              render: (_: any, r: Planned) =>
                r.template ? (
                  <span style={{ fontSize: 12 }}>
                    借 {r.debitCode} {r.debitName} / 贷 {r.creditCode} {r.creditName}
                  </span>
                ) : (
                  <span style={{ color: '#c9cdd4', fontSize: 12 }}>—</span>
                ),
            },
          ]}
        />
      </Modal>
    </div>
  );
}
