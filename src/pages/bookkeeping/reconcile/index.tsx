import React, { useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Grid, Message, Select, Space, Table, Tag, Typography } from '@arco-design/web-react';
import { IconRefresh, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { aggregateTrialByLevel, computeTrialBalance } from '@/bookkeeping/statements';
import {
  compareTrialBalance,
  parseExternalTrialBalance,
  type CompareRow,
  type ExternalTrialRow,
} from '@/bookkeeping/statementCompare';
import { readTableFile } from '@/bookkeeping/readTable';
import { parsePeriod, slicePeriod } from '@/bookkeeping/period';
import { formatMoney } from '@/bookkeeping/utils';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

const STATUS_META: Record<CompareRow['status'], { color: string; text: string }> = {
  match: { color: 'green', text: '一致' },
  diff: { color: 'red', text: '有差异' },
  onlyMine: { color: 'orange', text: '仅我方有' },
  onlyTheirs: { color: 'blue', text: '仅对方有' },
};

const money = (value: number) => (
  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatMoney(value)}</span>
);

export default function ReconcilePage() {
  const { enterprise, allData, accounts } = useEnterprise();
  const [external, setExternal] = useState<ExternalTrialRow[]>([]);
  const [fileName, setFileName] = useState('');
  const [onlyDiff, setOnlyDiff] = useState(true);
  const [level, setLevel] = useState(1);
  const [loading, setLoading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const raw = allData[enterprise.id];
  const periodKey = parsePeriod(enterprise.period).key;

  /** 我方按期间重算的余额表 */
  const mine = useMemo(() => {
    if (!raw) return [];
    const view = slicePeriod(raw, periodKey);
    const opening = raw.openings?.[periodKey] || [];
    const trial = computeTrialBalance(view.vouchers, opening);
    return aggregateTrialByLevel(trial, level);
  }, [raw, periodKey, level]);

  const summary = useMemo(
    () => (external.length ? compareTrialBalance(mine, external) : null),
    [mine, external]
  );

  const rows = useMemo(() => {
    if (!summary) return [];
    return onlyDiff ? summary.rows.filter((row) => row.status !== 'match') : summary.rows;
  }, [summary, onlyDiff]);

  const upload = async (file: File) => {
    setLoading(true);
    try {
      const table = await readTableFile(file);
      const parsed = parseExternalTrialBalance(table);
      setExternal(parsed);
      setFileName(file.name);
      Message.success(`已读入 ${parsed.length} 个科目`);
    } catch (error) {
      console.error('[对账报告] 解析失败', error);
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
              对账报告
            </Title>
            <Text type="secondary">
              上传其他财务软件导出的「科目余额表」，系统按同一期间重算一遍并逐科目比对，确认迁移是否准确。
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period} · 按 {level} 级科目对比
                {fileName ? ` · ${fileName}` : ''}
              </Text>
            </div>
          </div>
          <Space>
            <Select
              size="small"
              style={{ width: 130 }}
              value={level}
              onChange={(value) => setLevel(Number(value))}
              options={[
                { label: '一级科目', value: 1 },
                { label: '二级科目', value: 2 },
                { label: '全部明细', value: 0 },
              ]}
            />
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
            <Button
              type="primary"
              icon={<IconUpload />}
              loading={loading}
              onClick={() => fileRef.current?.click()}
            >
              上传对方余额表
            </Button>
            {external.length > 0 && (
              <Button
                icon={<IconRefresh />}
                onClick={() => {
                  setExternal([]);
                  setFileName('');
                }}
              >
                清空
              </Button>
            )}
          </Space>
        </div>
      </Card>

      {!summary && (
        <Card style={{ marginTop: 16 }}>
          <Text type="secondary">
            支持对方系统导出的科目余额表，需包含「科目编码 / 本期借方 / 本期贷方」，有期初与期末列更好。
            上传后按「本期发生额」与「期末净额」逐科目比对。
          </Text>
        </Card>
      )}

      {summary && (
        <>
          <Row gutter={16} style={{ marginTop: 16 }}>
            <Col span={6}>
              <Card>
                <Text type="secondary">一致科目</Text>
                <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: '#00b42a' }}>{summary.matched}</div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">有差异</Text>
                <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: summary.diffs ? '#f53f3f' : '#00b42a' }}>
                  {summary.diffs}
                </div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">仅我方有</Text>
                <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: summary.onlyMine ? '#ff7d00' : '#00b42a' }}>
                  {summary.onlyMine}
                </div>
              </Card>
            </Col>
            <Col span={6}>
              <Card>
                <Text type="secondary">仅对方有</Text>
                <div style={{ fontSize: 24, fontWeight: 600, marginTop: 6, color: summary.onlyTheirs ? '#165dff' : '#00b42a' }}>
                  {summary.onlyTheirs}
                </div>
              </Card>
            </Col>
          </Row>

          <Alert
            style={{ marginTop: 16 }}
            type={summary.consistent ? 'success' : 'warning'}
            content={
              summary.consistent
                ? '全部科目一致：本期发生额与期末净额完全对得上，迁移结果可以直接使用。'
                : `共有 ${summary.diffs + summary.onlyMine + summary.onlyTheirs} 个科目存在差异，请逐项核对下方的差异清单。`
            }
          />

          <Card style={{ marginTop: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Title heading={6} style={{ margin: 0 }}>
                科目比对明细
              </Title>
              <Space>
                <Tag
                  color={onlyDiff ? 'arcoblue' : 'gray'}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setOnlyDiff(!onlyDiff)}
                >
                  {onlyDiff ? '只看差异' : '显示全部'}
                </Tag>
                <Text type="secondary" style={{ fontSize: 12 }}>
                  共 {rows.length} 行
                </Text>
              </Space>
            </div>
            <Table
              rowKey="code"
              size="small"
              pagination={{ pageSize: 20, sizeCanChange: false, showTotal: true }}
              data={rows}
              scroll={{ x: 1080 }}
              columns={[
                { title: '科目', dataIndex: 'name', width: 220, render: (_: unknown, row: CompareRow) => `${row.code} ${row.name}` },
                {
                  title: '状态',
                  dataIndex: 'status',
                  width: 100,
                  render: (status: CompareRow['status']) => (
                    <Tag color={STATUS_META[status].color}>{STATUS_META[status].text}</Tag>
                  ),
                },
                { title: '我方本期借', dataIndex: 'mineDebit', width: 120, align: 'right' as const, render: (v: number) => money(v) },
                { title: '对方本期借', dataIndex: 'theirDebit', width: 120, align: 'right' as const, render: (v: number) => money(v) },
                {
                  title: '借方差',
                  dataIndex: 'debitDiff',
                  width: 110,
                  align: 'right' as const,
                  render: (v: number) => (
                    <span style={{ color: Math.abs(v) > 0.005 ? '#f53f3f' : undefined }}>{money(v)}</span>
                  ),
                },
                { title: '我方本期贷', dataIndex: 'mineCredit', width: 120, align: 'right' as const, render: (v: number) => money(v) },
                { title: '对方本期贷', dataIndex: 'theirCredit', width: 120, align: 'right' as const, render: (v: number) => money(v) },
                {
                  title: '贷方差',
                  dataIndex: 'creditDiff',
                  width: 110,
                  align: 'right' as const,
                  render: (v: number) => (
                    <span style={{ color: Math.abs(v) > 0.005 ? '#f53f3f' : undefined }}>{money(v)}</span>
                  ),
                },
                {
                  title: '期末净额差',
                  dataIndex: 'endingDiff',
                  width: 120,
                  align: 'right' as const,
                  render: (v: number) => (
                    <span style={{ color: Math.abs(v) > 0.005 ? '#f53f3f' : undefined }}>{money(v)}</span>
                  ),
                },
              ]}
            />
          </Card>
        </>
      )}
    </>
  );
}
