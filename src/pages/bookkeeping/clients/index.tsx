import React, { useMemo, useState } from 'react';
import { useHistory } from 'react-router-dom';
import { Button, Card, Dropdown, Grid, Menu, Message, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconCheckCircle, IconDownload, IconRight } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { isPeriodLocked } from '@/bookkeeping/closing';
import { computeBalanceSheet, computeTrialBalance } from '@/bookkeeping/statements';
import { resolveOpening } from '@/bookkeeping/opening';
import { parsePeriod, slicePeriod } from '@/bookkeeping/period';
import { buildAllLedgerCsv, downloadCsv } from '@/bookkeeping/export';
import { createBackup } from '@/bookkeeping/remote';
import { buildAllStatementExports } from '@/bookkeeping/statementExport';
import { formatMoney } from '@/bookkeeping/utils';
import { buildPortalUrl, createShareLink, describeExpiry, isShareLinkValid } from '@/bookkeeping/shareLink';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

interface ClientRow {
  id: string;
  name: string;
  period: string;
  invoices: number;
  vouchers: number;
  openingBalanced: boolean;
  locked: boolean;
  sheetBalanced: boolean;
  assetTotal: number;
}

export default function ClientsPage() {
  const { enterprises, allData, batchClose, batchNextPeriod, setEnterpriseId, setShareLink, log } = useEnterprise();
  const history = useHistory();
  const [closing, setClosing] = useState(false);
  const [shareFor, setShareFor] = useState<ClientRow | null>(null);
  const [shareDays, setShareDays] = useState<number>(30);

  const rows = useMemo<ClientRow[]>(() => {
    return enterprises.map((item) => {
      const raw = allData[item.id] ?? { invoices: [], vouchers: [] };
      const key = parsePeriod(item.period).key;
      const view = slicePeriod(raw, key);
      const opening = resolveOpening(raw, key);
      const trial = computeTrialBalance(view.vouchers, opening);
      const openingDebit = trial.reduce((sum, row) => sum + row.openingDebit, 0);
      const openingCredit = trial.reduce((sum, row) => sum + row.openingCredit, 0);
      // 每个客户的科目体系可能不同，用各自的科目表；缺省时函数内部回落标准科目
      const sheet = computeBalanceSheet(view.vouchers, opening, raw.accounts);
      return {
        id: item.id,
        name: item.name,
        period: item.period,
        invoices: view.invoices.length,
        vouchers: view.vouchers.length,
        openingBalanced: Math.abs(openingDebit - openingCredit) < 0.005,
        sheetBalanced: sheet.balanced,
        assetTotal: sheet.assetTotal,
        locked: isPeriodLocked(view.vouchers),
      };
    });
  }, [enterprises, allData]);

  const lockedCount = rows.filter((row) => row.locked).length;
  const readyCount = rows.filter((row) => !row.locked).length;

  const shareLinkOf = (id: string) => allData[id]?.share;

  const generateShareLink = () => {
    if (!shareFor) return;
    const link = createShareLink(shareDays > 0 ? shareDays : undefined);
    setEnterpriseId(shareFor.id);
    setShareLink(link);
    log('生成看账链接', `${shareFor.name} · ${shareDays > 0 ? shareDays + ' 天有效' : '长期有效'}`);
    Message.success('看账链接已生成');
  };

  const copyShareLink = async () => {
    if (!shareFor) return;
    const link = shareLinkOf(shareFor.id);
    if (!link) {
      Message.warning('请先生成链接');
      return;
    }
    const url = buildPortalUrl(window.location.origin, shareFor.id, link.token);
    try {
      await navigator.clipboard.writeText(url);
      Message.success('链接已复制，可发给客户');
    } catch {
      Message.info(url);
    }
  };
  const exportAllLedger = () => {
    const { headers, rows: csvRows } = buildAllLedgerCsv(enterprises, allData);
    if (!csvRows.length) {
      Message.info('还没有可导出的凭证');
      return;
    }
    downloadCsv('全部客户台账.csv', headers, csvRows);
    Message.success(`已导出 ${enterprises.length} 户、${csvRows.length} 行分录`);
  };

  const exportStatement = (key: string) => {
    const all = buildAllStatementExports(enterprises, allData);
    const target = all.find((item) => item.key === key);
    if (!target || !target.rows.length) {
      Message.info('没有可导出的数据');
      return;
    }
    downloadCsv(`${target.title}-全部客户.csv`, target.headers, target.rows);
    Message.success(`已导出 ${target.title}（${target.rows.length} 行）`);
  };

  const runBatchNext = async () => {
    // 批量翻月会生成下期期初，先留一份快照
    await createBackup();
    const result = batchNextPeriod();
    if (result.advanced.length) {
      Message.success(`已翻月 ${result.advanced.length} 户：${result.advanced.join('、')}`);
    } else {
      Message.info('没有可翻月的客户（需先完成结账）');
    }
  };

  const runBatchClose = async () => {
    // 批量结账会写入结转凭证，先留一份快照
    await createBackup();
    setClosing(true);
    try {
      const result = batchClose();
      if (result.closed.length) {
        Message.success(`已结账 ${result.closed.length} 户：${result.closed.join('、')}`);
      } else {
        Message.info('没有可结账的客户（已结账或本期没有凭证）');
      }
    } finally {
      setClosing(false);
    }
  };

  const openClient = (id: string) => {
    setEnterpriseId(id);
    history.push('/bookkeeping/ledger');
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              客户总览
            </Title>
            <Text type="secondary">
              所有客户的本期进度一屏看完：期初是否平衡、凭证是否齐、有没有结账、报表是否勾稽。
            </Text>
          </div>
          <Space>
            <Button icon={<IconDownload />} onClick={exportAllLedger}>
              导出全部台账
            </Button>
            <Dropdown
              position="br"
              droplist={
                <Menu onClickMenuItem={(key) => exportStatement(key as string)}>
                  <Menu.Item key="balance">资产负债表</Menu.Item>
                  <Menu.Item key="income">利润表</Menu.Item>
                  <Menu.Item key="cash">现金流量表</Menu.Item>
                  <Menu.Item key="trial">科目余额表</Menu.Item>
                </Menu>
              }
            >
              <Button icon={<IconDownload />}>批量导出报表</Button>
            </Dropdown>
            <Button icon={<IconRight />} onClick={runBatchNext} disabled={lockedCount === 0}>
              批量翻月（{lockedCount} 户已结）
            </Button>
            <Button
              type="primary"
              icon={<IconCheckCircle />}
              loading={closing}
              onClick={runBatchClose}
            >
              批量结账（{readyCount} 户可结）
            </Button>
          </Space>
        </div>
      </Card>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <Col span={6}>
          <Card>
            <Text type="secondary">客户数</Text>
            <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6 }}>{rows.length}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Text type="secondary">已结账</Text>
            <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: '#00b42a' }}>{lockedCount}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Text type="secondary">待结账</Text>
            <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: '#ff7d00' }}>{rows.length - lockedCount}</div>
          </Card>
        </Col>
        <Col span={6}>
          <Card>
            <Text type="secondary">报表勾稽异常</Text>
            <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: rows.some((row) => !row.sheetBalanced) ? '#f53f3f' : '#00b42a' }}>
              {rows.filter((row) => !row.sheetBalanced).length}
            </div>
          </Card>
        </Col>
      </Row>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="id"
          pagination={false}
          data={rows}
          columns={[
            {
              title: '客户',
              dataIndex: 'name',
              render: (name: string, row: ClientRow) => (
                <div>
                  <div style={{ fontWeight: 600 }}>{name}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>{row.period}</Text>
                </div>
              ),
            },
            { title: '发票', dataIndex: 'invoices', width: 90, align: 'right' as const },
            { title: '凭证', dataIndex: 'vouchers', width: 90, align: 'right' as const },
            {
              title: '期初',
              width: 100,
              render: (_: unknown, row: ClientRow) =>
                row.openingBalanced ? <Tag color="green">平衡</Tag> : <Tag color="red">不平</Tag>,
            },
            {
              title: '结账',
              width: 110,
              render: (_: unknown, row: ClientRow) =>
                row.locked ? <Tag color="green">已结账</Tag> : <Tag color="orange">待结账</Tag>,
            },
            {
              title: '资产负债表',
              width: 130,
              render: (_: unknown, row: ClientRow) =>
                row.sheetBalanced ? <Tag color="green">勾稽通过</Tag> : <Tag color="red">勾稽失败</Tag>,
            },
            {
              title: '资产合计',
              width: 150,
              align: 'right' as const,
              render: (_: unknown, row: ClientRow) => (
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(row.assetTotal)}</span>
              ),
            },
            {
              title: '',
              width: 90,
              render: (_: unknown, row: ClientRow) => (
                <Space size={4}>
                  <Button size="mini" icon={<IconRight />} onClick={() => openClient(row.id)}>
                    进入
                  </Button>
                  <Button
                    size="mini"
                    type="text"
                    onClick={() => window.open(`/portal?e=${row.id}`, '_blank')}
                  >
                    看账
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Card>
    </>
  );
}
