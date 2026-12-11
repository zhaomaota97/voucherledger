import React, { useEffect, useMemo, useState } from 'react';
import {
  Button,
  Card,
  Input,
  Message,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDelete, IconPlus } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';
import { useEnterprise } from '@/bookkeeping/enterprise';

interface SettleTemplate {
  name: string;
  direction: 'in' | 'out';
  keywords: string[];
  debitCode: string;
  debitName: string;
  creditCode: string;
  creditName: string;
}

/** 结算模板：银行流水导入后按「方向 + 摘要关键词」匹配，自动生成凭证 */
export default function SettleTemplatesPage() {
  const { accounts } = useEnterprise();
  const [items, setItems] = useState<SettleTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = () => {
    setLoading(true);
    (enterpriseApi as any)
      .settleTemplates()
      .then((res: any) => setItems(res.items || []))
      .catch((e: any) => Message.error(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const accountOptions = useMemo(
    () => (accounts || []).map((a) => ({ label: `${a.code} ${a.name}`, value: a.code })),
    [accounts]
  );

  const update = (index: number, patch: Partial<SettleTemplate>) => {
    setItems((cur) => cur.map((it, i) => (i === index ? { ...it, ...patch } : it)));
  };

  const save = async () => {
    setSaving(true);
    try {
      await (enterpriseApi as any).saveSettleTemplates(items);
      Message.success('已保存结算模板');
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  };

  const pickAccount = (code: string) => {
    const acc = (accounts || []).find((a) => a.code === code);
    return acc?.name || '';
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>结算模板</Typography.Title>
      <Typography.Text type="secondary">
        银行流水导入后，按「收/付方向 + 摘要关键词」匹配这里的模板，自动生成凭证；匹配不上的流水会停在「需确认」。
      </Typography.Text>

      <Card style={{ marginTop: 12 }}>
        <Space style={{ marginBottom: 12 }}>
          <Button type="primary" loading={saving} onClick={save}>
            保存
          </Button>
          <Button
            icon={<IconPlus />}
            onClick={() =>
              setItems([
                ...items,
                {
                  name: '',
                  direction: 'in',
                  keywords: [],
                  debitCode: '1002',
                  debitName: '银行存款',
                  creditCode: '1122',
                  creditName: '应收账款',
                },
              ])
            }
          >
            新增模板
          </Button>
          <Tag color="arcoblue">{items.length} 套</Tag>
        </Space>

        <Table
          rowKey={(r: any) => `${r.name}-${r.keywords?.join('|') || ''}-${r.debitCode}-${r.creditCode}`}
          loading={loading}
          pagination={false}
          data={items}
          scroll={{ x: 1100 }}
          columns={[
            {
              title: '模板名',
              dataIndex: 'name',
              width: 160,
              render: (v: string, _: any, i: number) => (
                <Input value={v} onChange={(nv) => update(i, { name: nv })} placeholder="如 收到货款" />
              ),
            },
            {
              title: '方向',
              dataIndex: 'direction',
              width: 110,
              render: (v: string, _: any, i: number) => (
                <Select
                  value={v}
                  onChange={(nv) => update(i, { direction: nv as 'in' | 'out' })}
                  options={[
                    { label: '收款（钱进来）', value: 'in' },
                    { label: '付款（钱出去）', value: 'out' },
                  ]}
                />
              ),
            },
            {
              title: '摘要关键词（逗号分隔）',
              dataIndex: 'keywords',
              width: 260,
              render: (v: string[], _: any, i: number) => (
                <Input
                  value={(v || []).join(',')}
                  onChange={(nv) =>
                    update(i, {
                      keywords: nv
                        .split(/[,，\s]+/)
                        .map((x) => x.trim())
                        .filter(Boolean),
                    })
                  }
                  placeholder="货款,销售,收款"
                />
              ),
            },
            {
              title: '借方科目',
              dataIndex: 'debitCode',
              width: 220,
              render: (v: string, _: any, i: number) => (
                <Select
                  showSearch
                  value={v || undefined}
                  options={accountOptions}
                  onChange={(nv) => update(i, { debitCode: nv as string, debitName: pickAccount(nv as string) })}
                  filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
                  style={{ width: '100%' }}
                />
              ),
            },
            {
              title: '贷方科目',
              dataIndex: 'creditCode',
              width: 220,
              render: (v: string, _: any, i: number) => (
                <Select
                  showSearch
                  value={v || undefined}
                  options={accountOptions}
                  onChange={(nv) => update(i, { creditCode: nv as string, creditName: pickAccount(nv as string) })}
                  filterOption={(input, option: any) => String(option.props?.label || '').includes(input)}
                  style={{ width: '100%' }}
                />
              ),
            },
            {
              title: '',
              width: 60,
              render: (_: any, __: any, i: number) => (
                <Button
                  type="text"
                  icon={<IconDelete />}
                  onClick={() => setItems((cur) => cur.filter((_, idx) => idx !== i))}
                />
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
