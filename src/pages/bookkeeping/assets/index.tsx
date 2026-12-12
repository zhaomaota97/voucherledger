import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  DatePicker,
  Input,
  InputNumber,
  Message,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { useQueryPeriod } from '@/bookkeeping/period-scope';
import PeriodPicker from '@/components/PeriodPicker';
import { createCustomVoucher } from '@/bookkeeping/utils';
import {
  AssetCard,
  AssetCategory,
  AssetData,
  computeDepreciation,
  depreciationTotals,
  emptyAssetData,
  newAssetCard,
  pickAssetAccounts,
} from '@/bookkeeping/assets';

const { Title, Text } = Typography;
const money = (v: number) =>
  (Number(v) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SETTING_KEY = 'assets';

export default function AssetsPage() {
  const { data: book, accounts, updateData, log, locked } = useEnterprise() as any;
  const periodKey = useQueryPeriod() || '2026-11';
  const [data, setData] = useState<AssetData>(emptyAssetData());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('cards');

  const load = () => {
    setLoading(true);
    enterpriseApi
      .setting(SETTING_KEY)
      .then((res: any) => {
        const value = (res?.value || {}) as AssetData;
        setData({
          categories: Array.isArray(value.categories) ? value.categories : [],
          cards: Array.isArray(value.cards) ? value.cards : [],
        });
      })
      .catch(() => setData(emptyAssetData()))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const save = async (next: AssetData) => {
    setSaving(true);
    try {
      await enterpriseApi.saveSetting(SETTING_KEY, next);
      setData(next);
      Message.success('已保存');
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  };

  const rows = useMemo(() => computeDepreciation(data, periodKey), [data, periodKey]);
  const totals = useMemo(() => depreciationTotals(rows), [rows]);

  const patchCategory = (index: number, patch: Partial<AssetCategory>) => {
    setData((prev) => ({
      ...prev,
      categories: prev.categories.map((item, i) => (i === index ? { ...item, ...patch } : item)),
    }));
  };

  const patchCard = (cardId: string, patch: Partial<AssetCard>) => {
    setData((prev) => ({
      ...prev,
      cards: prev.cards.map((card) => (card.id === cardId ? { ...card, ...patch } : card)),
    }));
  };

  const existing = useMemo(
    () =>
      (book?.vouchers || []).find(
        (v: any) => v.templateName === '计提折旧' && String(v.date || '').startsWith(periodKey)
      ),
    [book?.vouchers, periodKey]
  );

  const createVoucher = () => {
    if (locked) {
      Message.warning('期间已结账，不能新增凭证');
      return;
    }
    if (totals.current <= 0) {
      Message.warning('本月没有需要计提的折旧');
      return;
    }
    if (existing) {
      Message.warning(`本月已生成折旧凭证 ${existing.number}，如需重做请先删除该凭证`);
      return;
    }
    const expense = pickAssetAccounts(accounts).expense;
    const accumulated = pickAssetAccounts(accounts).accumulated;
    const voucher = createCustomVoucher(
      {
        date: `${periodKey}-28`,
        summary: `计提${Number(periodKey.slice(5, 7))}月折旧`,
        periodKey,
        lines: [
          { accountCode: expense.code, debit: totals.current, credit: 0, summary: '计提折旧' },
          { accountCode: accumulated.code, debit: 0, credit: totals.current, summary: '计提折旧' },
        ],
      },
      book?.vouchers || [],
      accounts
    );
    updateData((cur: any) => ({ ...cur, vouchers: [...cur.vouchers, { ...voucher, templateName: '计提折旧' }] }));
    log?.('计提折旧', `${voucher.number} 本月折旧 ${money(totals.current)}`);
    Message.success(`已生成折旧凭证 ${voucher.number}`);
  };

  return (
    <div style={{ padding: 12 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              固定资产
            </Title>
            <Text type="secondary" style={{ fontSize: 12 }}>
              平均年限法自动计提折旧（当月新增下月计提），可一键生成折旧凭证。
            </Text>
          </div>
          <Space>
            <PeriodPicker />
            <Button onClick={load} loading={loading}>
              刷新
            </Button>
            <Button type="primary" loading={saving} onClick={() => save(data)} disabled={locked}>
              保存全部
            </Button>
            <Button onClick={createVoucher} disabled={locked}>
              生成折旧凭证
            </Button>
          </Space>
        </div>

        {existing ? (
          <Tag color="green" style={{ marginBottom: 10 }}>
            本月已生成折旧凭证 {existing.number}
          </Tag>
        ) : null}

        <Tabs activeTab={tab} onChange={setTab}>
          <Tabs.TabPane key="cards" title="资产卡片">
            <Table
              rowKey="id"
              size="small"
              pagination={false}
              data={data.cards}
              columns={[
                {
                  title: '资产编码', width: 130,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.cards[i].code} onChange={(v) => patchCard(data.cards[i].id, { code: v })} />
                  ),
                },
                {
                  title: '资产名称', width: 180,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.cards[i].name} onChange={(v) => patchCard(data.cards[i].id, { name: v })} />
                  ),
                },
                {
                  title: '类别', width: 160,
                  render: (_: any, __: any, i: number) => (
                    <Select
                      size="small"
                      value={data.cards[i].categoryCode || undefined}
                      options={data.categories.map((c) => ({ label: c.name, value: c.code }))}
                      onChange={(v) => patchCard(data.cards[i].id, { categoryCode: String(v) })}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                {
                  title: '开始使用', width: 150,
                  render: (_: any, __: any, i: number) => (
                    <DatePicker
                      size="small"
                      value={data.cards[i].startDate}
                      onChange={(v) => patchCard(data.cards[i].id, { startDate: v || data.cards[i].startDate })}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                {
                  title: '原值', width: 140, align: 'right',
                  render: (_: any, __: any, i: number) => (
                    <InputNumber
                      size="small"
                      value={data.cards[i].originalCost}
                      onChange={(v) => patchCard(data.cards[i].id, { originalCost: Number(v) || 0 })}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                { title: '月折旧', width: 110, align: 'right', render: (_: any, r: any) => money(rows.find((x) => x.card.id === r.id)?.monthly || 0) },
                { title: '累计折旧', width: 120, align: 'right', render: (_: any, r: any) => money(rows.find((x) => x.card.id === r.id)?.accumulated || 0) },
                { title: '净值', width: 120, align: 'right', render: (_: any, r: any) => money(rows.find((x) => x.card.id === r.id)?.netValue || 0) },
                {
                  title: '', width: 50,
                  render: (_: any, r: any) => (
                    <a
                      style={{ color: '#f53f3f' }}
                      onClick={() => setData((prev) => ({ ...prev, cards: prev.cards.filter((card) => card.id !== r.id) }))}
                    >
                      <IconDelete />
                    </a>
                  ),
                },
              ] as any}
            />
            <Button
              icon={<IconPlus />}
              style={{ marginTop: 8 }}
              onClick={() => setData((prev) => ({ ...prev, cards: [...prev.cards, newAssetCard(periodKey)] }))}
            >
              新增资产
            </Button>
          </Tabs.TabPane>

          <Tabs.TabPane key="categories" title="资产类别">
            <Table
              rowKey="code"
              size="small"
              pagination={false}
              data={data.categories}
              columns={[
                {
                  title: '类别编码', width: 140,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.categories[i].code} onChange={(v) => patchCategory(i, { code: v })} />
                  ),
                },
                {
                  title: '类别名称', width: 200,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.categories[i].name} onChange={(v) => patchCategory(i, { name: v })} />
                  ),
                },
                {
                  title: '使用年限（月）', width: 150, align: 'right',
                  render: (_: any, __: any, i: number) => (
                    <InputNumber
                      size="small"
                      value={data.categories[i].lifeMonths}
                      onChange={(v) => patchCategory(i, { lifeMonths: Number(v) || 0 })}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                {
                  title: '残值率', width: 120, align: 'right',
                  render: (_: any, __: any, i: number) => (
                    <InputNumber
                      size="small"
                      value={data.categories[i].salvageRate}
                      onChange={(v) => patchCategory(i, { salvageRate: Number(v) || 0 })}
                      style={{ width: '100%' }}
                    />
                  ),
                },
                {
                  title: '', width: 50,
                  render: (_: any, __: any, i: number) => (
                    <a
                      style={{ color: '#f53f3f' }}
                      onClick={() => setData((prev) => ({ ...prev, categories: prev.categories.filter((_, x) => x !== i) }))}
                    >
                      <IconDelete />
                    </a>
                  ),
                },
              ] as any}
            />
            <Button
              icon={<IconPlus />}
              style={{ marginTop: 8 }}
              onClick={() =>
                setData((prev) => ({
                  ...prev,
                  categories: [
                    ...prev.categories,
                    { code: `A${prev.categories.length + 1}`, name: '', lifeMonths: 60, salvageRate: 0.05 },
                  ],
                }))
              }
            >
              新增类别
            </Button>
          </Tabs.TabPane>

          <Tabs.TabPane key="summary" title="折旧汇总表">
            <Table
              rowKey={(r: any) => r.card.id}
              size="small"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={rows}
              columns={[
                { title: '编码', dataIndex: ['card', 'code'], width: 120 },
                { title: '名称', dataIndex: ['card', 'name'], width: 180 },
                { title: '类别', dataIndex: 'categoryName', width: 140 },
                { title: '原值', align: 'right', render: (_: any, r: any) => money(r.card.originalCost) },
                { title: '月折旧', align: 'right', render: (_: any, r: any) => money(r.monthly) },
                { title: '已提月数', align: 'right', render: (_: any, r: any) => r.monthsUsed },
                { title: '本月折旧', align: 'right', render: (_: any, r: any) => <b>{money(r.current)}</b> },
                { title: '累计折旧', align: 'right', render: (_: any, r: any) => money(r.accumulated) },
                { title: '净值', align: 'right', render: (_: any, r: any) => money(r.netValue) },
              ] as any}
              summary={() => (
                <Table.Summary.Row>
                  <Table.Summary.Cell><b>合计</b></Table.Summary.Cell>
                  <Table.Summary.Cell />
                  <Table.Summary.Cell />
                  <Table.Summary.Cell>{money(totals.originalCost)}</Table.Summary.Cell>
                  <Table.Summary.Cell />
                  <Table.Summary.Cell />
                  <Table.Summary.Cell><b>{money(totals.current)}</b></Table.Summary.Cell>
                  <Table.Summary.Cell>{money(totals.accumulated)}</Table.Summary.Cell>
                  <Table.Summary.Cell>{money(totals.netValue)}</Table.Summary.Cell>
                </Table.Summary.Row>
              )}
            />
          </Tabs.TabPane>

          <Tabs.TabPane key="detail" title="折旧明细表">
            <Table
              rowKey={(r: any) => `${r.card.id}-${r.monthsUsed}`}
              size="small"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={rows}
              columns={[
                { title: '日期', render: () => `${periodKey}-28`, width: 110 },
                { title: '资产', dataIndex: ['card', 'name'], width: 180 },
                { title: '原值', align: 'right', render: (_: any, r: any) => money(r.card.originalCost) },
                { title: '残值率', align: 'right', render: (_: any, r: any) => `${(r.salvageRate * 100).toFixed(2)}%` },
                { title: '折旧年限(月)', align: 'right', render: (_: any, r: any) => r.lifeMonths },
                { title: '本月折旧', align: 'right', render: (_: any, r: any) => money(r.current) },
                { title: '累计折旧', align: 'right', render: (_: any, r: any) => money(r.accumulated) },
                { title: '净值', align: 'right', render: (_: any, r: any) => money(r.netValue) },
              ] as any}
            />
          </Tabs.TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
