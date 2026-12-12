import React, { useMemo, useState } from 'react';
import { Button, Card, Input, Message, Select, Space, Switch, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconPlus, IconRefresh } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { readTableFile } from '@/bookkeeping/readTable';
import { downloadCsv } from '@/bookkeeping/export';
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
  const importRef = React.useRef<HTMLInputElement>(null);
  const [keyword, setKeyword] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [levelFilter, setLevelFilter] = useState<number>(0);

  /** 显示用的过滤视图（不改变底层数据） */
  const visibleRows = useMemo(() => {
    const text = keyword.trim();
    return rows.filter((row) => {
      if (categoryFilter !== 'all' && row.category !== categoryFilter) return false;
      const level = row.level || (row.code.length === 4 ? 1 : row.code.length === 7 ? 2 : 3);
      if (levelFilter && level !== levelFilter) return false;
      if (!text) return true;
      return row.code.includes(text) || row.name.includes(text);
    });
  }, [rows, keyword, categoryFilter, levelFilter]);

  const patch = (key: string, next: Partial<AccountRow>) => {
    setRows((current) => current.map((row) => (row._key === key ? { ...row, ...next } : row)));
  };

  const addRow = () => {
    setRows((current) => [
      ...current,
      { _key: makeKey(), code: '', name: '', category: 'asset', direction: 'debit', enabled: true },
    ]);
  };

  const removeRow = (key: string) => {
    setRows((current) => current.filter((row) => row._key !== key));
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

  /** 导出科目表为 CSV（Excel 可直接打开） */
  const exportCsv = () => {
    downloadCsv(
      '科目表.csv',
      ['编码', '名称', '类别', '方向', '启用', '上级', '级次'],
      rows.map((row) => [
        row.code,
        row.name,
        CATEGORY_LABEL[row.category] || '',
        DIRECTION_LABEL[row.direction] || '',
        row.enabled === false ? '停用' : '启用',
        row.parent || '',
        row.level || '',
      ])
    );
    Message.success(`已导出 ${rows.length} 个科目`);
  };

  /** 从 Excel/CSV 导入科目（按编码合并：有则更新，无则新增） */
  const importFileAsAccounts = async (file: File) => {
    try {
      const table = (await readTableFile(file)) as any[][];
      if (!table.length) throw new Error('文件里没有数据');
      const header = table[0].map((cell) => String(cell ?? '').trim());
      const codeIndex = header.findIndex((h) => /编码|代码|code/i.test(h));
      const nameIndex = header.findIndex((h) => /名称|科目名|name/i.test(h));
      if (codeIndex < 0 || nameIndex < 0) throw new Error('表头需要包含「编码」和「名称」列');
      const categoryIndex = header.findIndex((h) => /类别|类型/.test(h));
      const directionIndex = header.findIndex((h) => /方向/.test(h));
      const enabledIndex = header.findIndex((h) => /启用|停用/.test(h));

      const categoryByLabel = new Map<string, AccountCategory>(
        (Object.keys(CATEGORY_LABEL) as AccountCategory[]).map((key) => [CATEGORY_LABEL[key], key])
      );
      const directionByLabel = new Map<string, AccountDirection>(
        (Object.keys(DIRECTION_LABEL) as AccountDirection[]).map((key) => [DIRECTION_LABEL[key], key])
      );

      const merged = new Map<string, any>(rows.map((row) => [row.code.trim(), { ...row }]));
      let added = 0;
      let updated = 0;

      table.slice(1).forEach((line) => {
        const code = String(line[codeIndex] ?? '').trim();
        const name = String(line[nameIndex] ?? '').trim();
        if (!code || !name) return;
        const categoryLabel = categoryIndex >= 0 ? String(line[categoryIndex] ?? '').trim() : '';
        const directionLabel = directionIndex >= 0 ? String(line[directionIndex] ?? '').trim() : '';
        const enabledLabel = enabledIndex >= 0 ? String(line[enabledIndex] ?? '').trim() : '';
        const existing = merged.get(code);
        const inferred = inferCategory(code);
        const patch = {
          code,
          name,
          category: categoryByLabel.get(categoryLabel) || existing?.category || inferred.category,
          direction: directionByLabel.get(directionLabel) || existing?.direction || inferred.direction,
          enabled: enabledLabel ? /启用|是|1/.test(enabledLabel) : existing?.enabled !== false,
          parent: existing?.parent,
          level: existing?.level,
          _key: existing?._key || makeKey(),
        };
        merged.set(code, existing ? { ...existing, ...patch } : patch);
        if (existing) updated += 1; else added += 1;
      });

      if (!added && !updated) throw new Error('没有读到有效的科目行');
      setRows(toEditable(Array.from(merged.values())));
      Message.success(`已导入：新增 ${added} 个，更新 ${updated} 个；请点「保存科目表」生效`);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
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
            <input
              type="file"
              accept=".csv,.xlsx"
              style={{ display: 'none' }}
              ref={importRef}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFileAsAccounts(file);
                event.target.value = '';
              }}
            />
            <Button onClick={() => importRef.current?.click()}>导入</Button>
            <Button onClick={exportCsv}>导出</Button>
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
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          <Input
            style={{ width: 240 }}
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索科目编码或名称"
            allowClear
          />
          <Select
            style={{ width: 140 }}
            value={categoryFilter}
            onChange={setCategoryFilter}
            options={[{ label: '全部类别', value: 'all' }, ...categoryOptions]}
          />
          <Select
            style={{ width: 140 }}
            value={levelFilter}
            onChange={(value) => setLevelFilter(Number(value))}
            options={[
              { label: '全部级次', value: 0 },
              { label: '一级科目', value: 1 },
              { label: '二级科目', value: 2 },
              { label: '三级科目', value: 3 },
            ]}
          />
          <Text type="secondary" style={{ fontSize: 12 }}>
            显示 {visibleRows.length} / {rows.length} 个
          </Text>
        </div>

        <Table
          rowKey="_key"
          pagination={{ pageSize: 50, sizeCanChange: false, showTotal: true }}
          scroll={{ x: 1040 }}
          data={visibleRows}
          columns={[
            {
              title: '编码',
              width: 150,
              render: (_: unknown, row: EditableAccount) => (
                <Input
                  value={row.code}
                  placeholder="如 1002"
                  onChange={(value) => {
                    const next: Partial<AccountRow> = { code: value };
                    if (value.length >= 4) Object.assign(next, inferCategory(value));
                    patch(row._key, next);
                  }}
                />
              ),
            },
            {
              title: '科目名称',
              width: 300,
              render: (_: unknown, row: EditableAccount) => (
                <Input
                  value={row.name}
                  placeholder="如 银行存款"
                  onChange={(value) => patch(row._key, { name: value })}
                />
              ),
            },
            {
              title: '级次',
              width: 80,
              render: (_: unknown, row: EditableAccount) => {
                const level = row.level || (row.code.length === 4 ? 1 : row.code.length === 7 ? 2 : 3);
                return <Tag color={level === 1 ? 'arcoblue' : 'gray'}>{level} 级</Tag>;
              },
            },
            {
              title: '类别',
              width: 130,
              render: (_: unknown, row: EditableAccount) => (
                <Select
                  value={row.category}
                  options={categoryOptions}
                  onChange={(value) => patch(row._key, { category: value as AccountCategory })}
                />
              ),
            },
            {
              title: '方向',
              width: 90,
              render: (_: unknown, row: EditableAccount) => (
                <Select
                  value={row.direction}
                  options={directionOptions}
                  onChange={(value) => patch(row._key, { direction: value as AccountDirection })}
                />
              ),
            },
            {
              title: '现金科目',
              width: 100,
              render: (_: unknown, row: EditableAccount) => (
                <Switch
                  size="small"
                  checked={Boolean(row.isCash)}
                  onChange={(checked) => patch(row._key, { isCash: checked })}
                />
              ),
            },
            {
              title: '启用',
              width: 80,
              render: (_: unknown, row: EditableAccount) => (
                <Switch
                  size="small"
                  checked={row.enabled !== false}
                  onChange={(checked) => patch(row._key, { enabled: checked })}
                />
              ),
            },
            {
              title: '',
              width: 60,
              render: (_: unknown, row: EditableAccount) => (
                <Button type="text" status="danger" icon={<IconDelete />} onClick={() => removeRow(row._key)} />
              ),
            },
          ]}
        />
        <div style={{ marginTop: 12 }}>
          <Tag color="arcoblue">提示</Tag>
          <Text type="secondary" style={{ fontSize: 12, marginLeft: 8 }}>
            停用的科目不会出现在期初余额里；已有凭证引用的科目即使停用也不影响历史数据。现金科目用于现金流量表判定货币资金。
          </Text>
        </div>
      </Card>
    </>
  );
}
