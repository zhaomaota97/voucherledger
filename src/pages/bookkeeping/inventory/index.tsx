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
import {
  InventoryData,
  InventoryDoc,
  InventoryItem,
  computeInventory,
  computeInventoryDetail,
  emptyInventoryData,
  lineAmount,
  newInventoryDoc,
} from '@/bookkeeping/inventory';

const { Title, Text } = Typography;
const money = (v: number) =>
  (Number(v) || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = (v: number) => (Number(v) || 0).toLocaleString('zh-CN', { maximumFractionDigits: 4 });

const SETTING_KEY = 'inventory';

export default function InventoryPage() {
  const { locked } = useEnterprise() as any;
  const periodKey = useQueryPeriod() || '2026-11';
  const [data, setData] = useState<InventoryData>(emptyInventoryData());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState('items');

  const load = () => {
    setLoading(true);
    enterpriseApi
      .setting(SETTING_KEY)
      .then((res: any) => {
        const value = (res?.value || {}) as InventoryData;
        setData({
          items: Array.isArray(value.items) ? value.items : [],
          docs: Array.isArray(value.docs) ? value.docs : [],
        });
      })
      .catch(() => setData(emptyInventoryData()))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const save = async (next: InventoryData) => {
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

  const addItem = () => {
    const item: InventoryItem = {
      code: `${5001 + data.items.length}`,
      name: '',
      unit: '件',
      spec: '',
    };
    setData({ ...data, items: [...data.items, item] });
  };

  const patchItem = (index: number, key: keyof InventoryItem, value: string) => {
    setData((prev) => ({
      ...prev,
      items: prev.items.map((item, i) => (i === index ? { ...item, [key]: value } : item)),
    }));
  };

  const addDoc = (kind: 'in' | 'out') => {
    const doc = newInventoryDoc(kind, `${periodKey}-30`);
    setData((prev) => ({ ...prev, docs: [...prev.docs, doc] }));
  };

  const patchDoc = (docId: string, patch: Partial<InventoryDoc>) => {
    setData((prev) => ({
      ...prev,
      docs: prev.docs.map((doc) => (doc.id === docId ? { ...doc, ...patch } : doc)),
    }));
  };

  const patchLine = (docId: string, lineIndex: number, patch: any) => {
    setData((prev) => ({
      ...prev,
      docs: prev.docs.map((doc) =>
        doc.id === docId
          ? {
              ...doc,
              lines: doc.lines.map((line, i) => (i === lineIndex ? { ...line, ...patch } : line)),
            }
          : doc
      ),
    }));
  };

  const summary = useMemo(() => computeInventory(data, periodKey), [data, periodKey]);
  const detail = useMemo(() => computeInventoryDetail(data, periodKey), [data, periodKey]);

  const itemOptions = data.items
    .filter((item) => item.code && item.name)
    .map((item) => ({ label: `${item.code} ${item.name}`, value: item.code }));

  const renderDoc = (doc: InventoryDoc) => (
    <Card key={doc.id} style={{ marginBottom: 12 }} size="small">
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' }}>
        <Tag color={doc.kind === 'in' ? 'green' : 'orange'}>{doc.kind === 'in' ? '入库单' : '出库单'}</Tag>
        <DatePicker
          size="small"
          value={doc.date}
          onChange={(v) => patchDoc(doc.id, { date: v || doc.date })}
          style={{ width: 150 }}
        />
        <Input
          size="small"
          placeholder="单据号（可留空）"
          value={doc.number || ''}
          onChange={(v) => patchDoc(doc.id, { number: v })}
          style={{ width: 160 }}
        />
        <Input
          size="small"
          placeholder="备注"
          value={doc.note || ''}
          onChange={(v) => patchDoc(doc.id, { note: v })}
          style={{ width: 220 }}
        />
        <a
          style={{ color: '#f53f3f' }}
          onClick={() =>
            setData((prev) => ({ ...prev, docs: prev.docs.filter((item) => item.id !== doc.id) }))
          }
        >
          <IconDelete /> 删除单据
        </a>
      </div>
      <Table
        rowKey={(r: any) => `${r.itemCode}-${r.qty}-${r.price || 0}`}
        size="mini"
        pagination={false}
        data={doc.lines}
        columns={[
          {
            title: '存货',
            width: 260,
            render: (_: any, __: any, i: number) => (
              <Select
                size="mini"
                showSearch
                value={doc.lines[i].itemCode || undefined}
                options={itemOptions}
                onChange={(v) => patchLine(doc.id, i, { itemCode: String(v) })}
                style={{ width: '100%' }}
              />
            ),
          },
          {
            title: '数量',
            width: 120,
            render: (_: any, __: any, i: number) => (
              <InputNumber
                size="mini"
                value={doc.lines[i].qty}
                onChange={(v) => patchLine(doc.id, i, { qty: Number(v) || 0 })}
                style={{ width: '100%' }}
              />
            ),
          },
          {
            title: doc.kind === 'in' ? '单价' : '单价（留空按加权平均）',
            width: 180,
            render: (_: any, __: any, i: number) => (
              <InputNumber
                size="mini"
                value={doc.lines[i].price}
                onChange={(v) => patchLine(doc.id, i, { price: Number(v) || 0 })}
                style={{ width: '100%' }}
              />
            ),
          },
          {
            title: '金额',
            width: 130,
            align: 'right',
            render: (_: any, __: any, i: number) => money(lineAmount(doc.lines[i])),
          },
          {
            title: '',
            width: 50,
            render: (_: any, __: any, i: number) => (
              <a
                style={{ color: '#f53f3f' }}
                onClick={() =>
                  patchDoc(doc.id, { lines: doc.lines.filter((_, idx) => idx !== i) })
                }
              >
                <IconDelete />
              </a>
            ),
          },
        ] as any}
      />
      <Button
        size="mini"
        icon={<IconPlus />}
        style={{ marginTop: 6 }}
        onClick={() =>
          patchDoc(doc.id, {
            lines: [...doc.lines, { itemCode: '', qty: 0, price: 0 }],
          })
        }
      >
        添加存货行
      </Button>
    </Card>
  );

  const docsOf = (kind: 'in' | 'out') =>
    data.docs
      .filter((doc) => doc.kind === kind && String(doc.date || '').slice(0, 7) === periodKey)
      .sort((a, b) => a.date.localeCompare(b.date));

  return (
    <div style={{ padding: 12 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              存货管理
            </Title>
            <Text type="secondary" style={{ fontSize: 12 }}>
              维护存货档案与出入库单，自动按加权平均计算收发与结存。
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
          </Space>
        </div>

        <Tabs activeTab={tab} onChange={setTab}>
          <Tabs.TabPane key="items" title="存货档案">
            <Table
              rowKey={(r: any) => `${r.code}`}
              size="small"
              pagination={false}
              data={data.items}
              columns={[
                {
                  title: '存货编码',
                  width: 140,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.items[i].code} onChange={(v) => patchItem(i, 'code', v)} />
                  ),
                },
                {
                  title: '存货名称',
                  width: 220,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.items[i].name} onChange={(v) => patchItem(i, 'name', v)} />
                  ),
                },
                {
                  title: '规格',
                  width: 160,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.items[i].spec || ''} onChange={(v) => patchItem(i, 'spec', v)} />
                  ),
                },
                {
                  title: '单位',
                  width: 100,
                  render: (_: any, __: any, i: number) => (
                    <Input size="small" value={data.items[i].unit} onChange={(v) => patchItem(i, 'unit', v)} />
                  ),
                },
                {
                  title: '',
                  width: 60,
                  render: (_: any, __: any, i: number) => (
                    <a
                      style={{ color: '#f53f3f' }}
                      onClick={() => setData((prev) => ({ ...prev, items: prev.items.filter((_, x) => x !== i) }))}
                    >
                      <IconDelete />
                    </a>
                  ),
                },
              ] as any}
            />
            <Button icon={<IconPlus />} style={{ marginTop: 8 }} onClick={addItem}>
              新增存货
            </Button>
          </Tabs.TabPane>

          <Tabs.TabPane key="in" title="入库单">
            <Button icon={<IconPlus />} style={{ marginBottom: 10 }} onClick={() => addDoc('in')}>
              新建入库单
            </Button>
            {docsOf('in').map(renderDoc)}
          </Tabs.TabPane>

          <Tabs.TabPane key="out" title="出库单">
            <Button icon={<IconPlus />} style={{ marginBottom: 10 }} onClick={() => addDoc('out')}>
              新建出库单
            </Button>
            {docsOf('out').map(renderDoc)}
          </Tabs.TabPane>

          <Tabs.TabPane key="summary" title="收发汇总">
            <Table
              rowKey={(row: any) => row.item.code}
              size="small"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={summary}
              columns={[
                { title: '编码', dataIndex: ['item', 'code'], width: 110 },
                { title: '名称', dataIndex: ['item', 'name'], width: 180 },
                { title: '单位', dataIndex: ['item', 'unit'], width: 70 },
                { title: '期初数量', align: 'right', render: (_: any, r: any) => qty(r.openQty) },
                { title: '期初金额', align: 'right', render: (_: any, r: any) => money(r.openAmount) },
                { title: '入库数量', align: 'right', render: (_: any, r: any) => qty(r.inQty) },
                { title: '入库金额', align: 'right', render: (_: any, r: any) => money(r.inAmount) },
                { title: '出库数量', align: 'right', render: (_: any, r: any) => qty(r.outQty) },
                { title: '出库金额', align: 'right', render: (_: any, r: any) => money(r.outAmount) },
                { title: '结存数量', align: 'right', render: (_: any, r: any) => <b>{qty(r.closeQty)}</b> },
                { title: '结存金额', align: 'right', render: (_: any, r: any) => <b>{money(r.closeAmount)}</b> },
                { title: '平均单价', align: 'right', render: (_: any, r: any) => money(r.avgPrice) },
              ] as any}
            />
          </Tabs.TabPane>

          <Tabs.TabPane key="detail" title="收发明细">
            <Table
              rowKey={(row: any) => `${row.docId}-${row.itemCode}-${row.date}-${row.inQty}-${row.outQty}`}
              size="small"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={detail}
              columns={[
                { title: '日期', dataIndex: 'date', width: 110 },
                { title: '单据', dataIndex: 'number', width: 120 },
                { title: '存货', dataIndex: 'itemName', width: 180 },
                { title: '单位', dataIndex: 'unit', width: 70 },
                { title: '入库数量', align: 'right', render: (_: any, r: any) => (r.inQty ? qty(r.inQty) : '') },
                { title: '入库单价', align: 'right', render: (_: any, r: any) => (r.inQty ? money(r.inPrice) : '') },
                { title: '入库金额', align: 'right', render: (_: any, r: any) => (r.inAmount ? money(r.inAmount) : '') },
                { title: '出库数量', align: 'right', render: (_: any, r: any) => (r.outQty ? qty(r.outQty) : '') },
                { title: '出库单价', align: 'right', render: (_: any, r: any) => (r.outQty ? money(r.outPrice) : '') },
                { title: '出库金额', align: 'right', render: (_: any, r: any) => (r.outAmount ? money(r.outAmount) : '') },
                { title: '结存数量', align: 'right', render: (_: any, r: any) => qty(r.balanceQty) },
                { title: '结存金额', align: 'right', render: (_: any, r: any) => money(r.balanceAmount) },
              ] as any}
            />
          </Tabs.TabPane>
        </Tabs>
      </Card>
    </div>
  );
}
