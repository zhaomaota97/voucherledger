import React, { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  InputNumber,
  Message,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDelete, IconPlus, IconRefresh } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { defaultOpeningRows, openingTotals } from '@/bookkeeping/opening';
import type { OpeningRow } from '@/bookkeeping/opening';
import { formatMoney } from '@/bookkeeping/utils';

const { Title, Text } = Typography;

interface EditableRow extends OpeningRow {
  _key: string;
}

const makeKey = () => `row-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

const toEditable = (rows: OpeningRow[]): EditableRow[] =>
  rows.map((row) => ({ ...row, _key: makeKey() }));

export default function OpeningPage() {
  const { enterprise, opening, setOpening, accounts } = useEnterprise();
  const [rows, setRows] = useState<EditableRow[]>(() => toEditable(opening));

  const totals = useMemo(() => openingTotals(rows), [rows]);

  const patch = (index: number, next: Partial<OpeningRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...next } : row)));
  };

  const addRow = () => {
    setRows((current) => [...current, { _key: makeKey(), code: '', name: '', debit: 0, credit: 0 }]);
  };

  const removeRow = (index: number) => {
    setRows((current) => current.filter((_, i) => i !== index));
  };

  const save = () => {
    const cleaned = rows
      .map(({ _key, ...row }) => row)
      .filter((row) => row.code.trim() !== '')
      .map((row) => ({
        ...row,
        code: row.code.trim(),
        name: row.name.trim() || row.code.trim(),
        debit: Number(row.debit) || 0,
        credit: Number(row.credit) || 0,
      }));
    if (!cleaned.length) {
      Message.warning('至少要有一行期初余额');
      return;
    }
    setOpening(cleaned);
    Message.success(totals.balanced ? '期初余额已保存' : '已保存，但借贷尚未平衡，请继续调整');
  };

  const columns = [
    {
      title: '科目编码',
      width: 150,
      render: (_: unknown, __: EditableRow, index: number) => (
        <Input
          value={rows[index].code}
          placeholder="如 1002"
          onChange={(value) => patch(index, { code: value })}
        />
      ),
    },
    {
      title: '科目名称',
      width: 260,
      render: (_: unknown, __: EditableRow, index: number) => (
        <Input
          value={rows[index].name}
          placeholder="如 银行存款"
          onChange={(value) => patch(index, { name: value })}
        />
      ),
    },
    {
      title: '期初借方',
      width: 200,
      align: 'right' as const,
      render: (_: unknown, __: EditableRow, index: number) => (
        <InputNumber
          value={rows[index].debit}
          min={0}
          precision={2}
          hideControl
          style={{ width: '100%' }}
          onChange={(value) => patch(index, { debit: Number(value) || 0 })}
        />
      ),
    },
    {
      title: '期初贷方',
      width: 200,
      align: 'right' as const,
      render: (_: unknown, __: EditableRow, index: number) => (
        <InputNumber
          value={rows[index].credit}
          min={0}
          precision={2}
          hideControl
          style={{ width: '100%' }}
          onChange={(value) => patch(index, { credit: Number(value) || 0 })}
        />
      ),
    },
    {
      title: '',
      width: 60,
      render: (_: unknown, __: EditableRow, index: number) => (
        <Button
          type="text"
          status="danger"
          icon={<IconDelete />}
          onClick={() => removeRow(index)}
        />
      ),
    },
  ];

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              期初余额
            </Title>
            <Text type="secondary">
              建账时录入启用期间的期初余额。借贷合计必须相等，后续的科目余额表和资产负债表都从这里取数。
            </Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                {enterprise.name} · {enterprise.period} · {enterprise.standard}
              </Text>
            </div>
          </div>
          <Space>
            <Button
              icon={<IconRefresh />}
              onClick={() =>
                setRows(
                  toEditable(
                    accounts
                      .filter((account) => account.enabled !== false)
                      .map((account) => ({
                        code: account.code,
                        name: account.name,
                        debit: 0,
                        credit: 0,
                      }))
                  )
                )
              }
            >
              按科目表重建（清零）
            </Button>
            <Button icon={<IconPlus />} onClick={addRow}>
              添加科目
            </Button>
            <Button type="primary" onClick={save}>
              保存期初
            </Button>
          </Space>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 12,
            gap: 16,
          }}
        >
          <Space size={20}>
            <span>
              <Text type="secondary">借方合计 </Text>
              <Text bold style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(totals.debit)}
              </Text>
            </span>
            <span>
              <Text type="secondary">贷方合计 </Text>
              <Text bold style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(totals.credit)}
              </Text>
            </span>
            <span>
              <Text type="secondary">差额 </Text>
              <Text bold style={{ fontVariantNumeric: 'tabular-nums' }}>
                {formatMoney(totals.difference)}
              </Text>
            </span>
          </Space>
          <Tag color={totals.balanced ? 'green' : 'red'}>
            {totals.balanced ? '试算平衡' : '借贷不平'}
          </Tag>
        </div>

        {!totals.balanced && (
          <Alert
            style={{ marginBottom: 12 }}
            type="warning"
            content="借贷合计不相等时，资产负债表一定不会平。请检查是否有科目漏录或方向填反。"
          />
        )}

        <Table
          data={rows}
          columns={columns}
          rowKey="_key"
          pagination={false}
          border={false}
          scroll={{ y: 520 }}
        />
      </Card>
    </>
  );
}
