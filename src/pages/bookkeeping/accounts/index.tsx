import React, { useState } from 'react';
import { Button, Card, Input, Message, Select, Space, Switch, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus, IconRefresh } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import {
  CATEGORY_LABEL,
  DIRECTION_LABEL,
  defaultAccounts,
  inferCategory,
  sortAccounts,
  validateAccounts,
  type AccountCategory,
  type AccountDirection,
  type AccountRow,
} from '@/bookkeeping/accounts';

const { Title, Text } = Typography;

interface EditableAccount extends AccountRow {
  _key: string;
}

const makeKey = () => `acc-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

const toEditable = (rows: AccountRow[]): EditableAccount[] =>
  sortAccounts(rows).map((row) => ({ ...row, enabled: row.enabled !== false, _key: makeKey() }));

const categoryOptions = (Object.keys(CATEGORY_LABEL) as AccountCategory[]).map((value) => ({
  label: CATEGORY_LABEL[value],
  value,
}));

const directionOptions = (Object.keys(DIRECTION_LABEL) as AccountDirection[]).map((value) => ({
  label: DIRECTION_LABEL[value],
  value,
}));

export default function AccountsPage() {
  const { enterprise, accounts, setAccounts } = useEnterprise();
  const [rows, setRows] = useState<EditableAccount[]>(() => toEditable(accounts));

  const patch = (index: number, next: Partial<AccountRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...next } : row)));
  };

  const addRow = () => {
    setRows((current) => [
      ...current,
      { _key: makeKey(), code: '', name: '', category: 'asset', direction: 'debit', enabled: true },
    ]);
  };

  const removeRow = (index: number) => {
    setRows((current) => current.filter((_, i) => i !== index));
  };

  const save = () => {
    const cleaned = rows.map(({ _key, ...row }) => ({
      ...row,
      code: row.code.trim(),
      name: row.name.trim(),
    }));
    const error = validateAccounts(cleaned);
    if (error) {
      Message.error(error);
      return;
    }
    setAccounts(sortAccounts(cleaned));
    Message.success(`科目表已保存，共 ${cleaned.length} 个科目`);
  };

  const enabledCount = rows.filter((row) => row.enabled !== false).length;

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              科目表
            </Title>
            <Text type="secondary">
              每个账套独立的科目体系。编码 4 位为一级科目，可继续加 2 位明细（如 2221 应交税费 → 222101 应交增值税）。
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · 共 {rows.length} 个科目，启用 {enabledCount} 个
              </Text>
            </div>
          </div>
          <Space>
            <Button icon={<IconRefresh />} onClick={() => setRows(toEditable(defaultAccounts()))}>
              载入标准科目
            </Button>
            <Button icon={<IconPlus />} onClick={addRow}>
              新增科目
            </Button>
            <Button type="primary" onClick={save}>
              保存科目表
            </Button>
          </Space>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="_key"
          pagination={false}
          scroll={{ y: 560 }}
          data={rows}
          columns={[
            {
              title: '科目编码',
              width: 160,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Input
                  value={rows[index].code}
                  placeholder="如 1002"
                  onChange={(value) => {
                    patch(index, { code: value });
                    const inferred = inferCategory(value);
                    if (value.length >= 4) {
                      patch(index, { code: value, ...inferred });
                    }
                  }}
                />
              ),
            },
            {
              title: '科目名称',
              width: 240,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Input
                  value={rows[index].name}
                  placeholder="如 银行存款"
                  onChange={(value) => patch(index, { name: value })}
                />
              ),
            },
            {
              title: '类别',
              width: 150,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Select
                  value={rows[index].category}
                  options={categoryOptions}
                  onChange={(value) => patch(index, { category: value as AccountCategory })}
                />
              ),
            },
            {
              title: '余额方向',
              width: 110,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Select
                  value={rows[index].direction}
                  options={directionOptions}
                  onChange={(value) => patch(index, { direction: value as AccountDirection })}
                />
              ),
            },
            {
              title: '启用',
              width: 90,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Switch
                  size="small"
                  checked={rows[index].enabled !== false}
                  onChange={(checked) => patch(index, { enabled: checked })}
                />
              ),
            },
            {
              title: '',
              width: 60,
              render: (_: unknown, __: EditableAccount, index: number) => (
                <Button type="text" status="danger" icon={<IconDelete />} onClick={() => removeRow(index)} />
              ),
            },
          ]}
        />
        <div style={{ marginTop: 12 }}>
          <Tag color="arcoblue">提示</Tag>
          <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
            停用的科目不会出现在期初余额里；已有凭证引用的科目即使停用也不影响历史数据。
          </Text>
        </div>
      </Card>
    </>
  );
}
