import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  InputNumber,
  Message,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconDelete, IconDownload, IconPlus, IconRefresh, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { useQueryPeriod } from '@/bookkeeping/period-scope';
import { defaultOpeningRows, openingTotals } from '@/bookkeeping/opening';
import type { OpeningRow } from '@/bookkeeping/opening';
import {
  mergeOpeningRows,
  parseOpeningRows,
  OPENING_TEMPLATE_HEADERS,
} from '@/bookkeeping/openingImport';
import type { Cell } from '@/bookkeeping/invoiceRows';
import { readTableFile } from '@/bookkeeping/readTable';
import { downloadCsv } from '@/bookkeeping/export';
import { formatMoney } from '@/bookkeeping/utils';

const { Title, Text } = Typography;

interface EditableRow extends OpeningRow {
  _key: string;
}

const makeKey = () => `row-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;

const toEditable = (rows: OpeningRow[]): EditableRow[] =>
  rows.map((row) => ({ ...row, _key: makeKey() }));

export default function OpeningPage() {
  const { enterprise, opening, setOpening, accounts, data, allData, period } = useEnterprise() as any;
  const [rows, setRows] = useState<EditableRow[]>(() => toEditable(opening));
  const [importing, setImporting] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [onlyWithBalance, setOnlyWithBalance] = useState(true);
  const fileRef = useRef<HTMLInputElement>(null);

  const totals = useMemo(() => openingTotals(rows), [rows]);

  const periodKey = useQueryPeriod() || '2026-11';

  /** 本年累计借贷：年初到当前期间的所有分录 */
  const ytdMap = useMemo(() => {
    const map = new Map<string, { d: number; c: number }>();
    const vouchers = ((allData?.[enterprise?.id]?.vouchers || []) as any[]);
    vouchers.forEach((v) => {
      const month = String(v.date || '').slice(0, 7);
      if (!month || month > periodKey) return;
      (v.entries || []).forEach((e: any) => {
        const code = String(e.accountCode || '');
        if (!code) return;
        const debit = Number(e.debit) || 0;
        const credit = Number(e.credit) || 0;
        // 明细科目发生额要同时累加到上级科目（1002001 → 1002），否则总账/期初页取不到数
        const prefixes = new Set<string>([code]);
        for (let len = 4; len < code.length; len += 1) prefixes.add(code.slice(0, len));
        prefixes.forEach((key) => {
          const cur = map.get(key) || { d: 0, c: 0 };
          cur.d += debit;
          cur.c += credit;
          map.set(key, cur);
        });
      });
    });
    return map;
  }, [allData, enterprise, periodKey]);

  /** 年初余额：当年第一期（2026-01）的期初 */
  const yearBeginMap = useMemo(() => {
    const map = new Map<string, number>();
    const openings = (allData?.[enterprise?.id]?.openings || {}) as Record<string, any[]>;
    const jan = openings[`${periodKey.slice(0, 4)}-01`] || [];
    jan.forEach((o: any) => {
      map.set(String(o.code), (Number(o.debit) || 0) - (Number(o.credit) || 0));
    });
    return map;
  }, [allData, enterprise, periodKey]);

  /** 显示视图：404 个科目时默认只看有余额的，避免翻页找数 */
  const visibleRows = useMemo(() => {
    const text = keyword.trim();
    return rows.filter((row) => {
      if (onlyWithBalance && !row.debit && !row.credit) return false;
      if (!text) return true;
      return row.code.includes(text) || row.name.includes(text);
    });
  }, [rows, keyword, onlyWithBalance]);

  const downloadTemplate = () => {
    const sample = rows
      .filter((row) => row.code.trim())
      .slice(0, 5)
      .map((row) => [row.code, row.name, row.debit, row.credit]);
    downloadCsv('期初余额导入模板.csv', OPENING_TEMPLATE_HEADERS, sample);
    Message.success('模板已下载：科目编码 / 科目名称 / 期初借方 / 期初贷方');
  };

  const importFile = async (file: File) => {
    setImporting(true);
    try {
      const tableRows = await readTableFile(file);
      const result = parseOpeningRows(tableRows);
      const base = rows.map(({ _key, ...row }) => row);
      setRows(toEditable(mergeOpeningRows(base, result.rows)));
      const balanced = Math.abs(result.debit - result.credit) < 0.005;
      Message.success(
        `已导入 ${result.rows.length} 个科目：借 ${formatMoney(result.debit)} / 贷 ${formatMoney(
          result.credit
        )}${balanced ? '，试算平衡' : '，借贷不平请检查'}；确认无误后点「保存期初」`
      );
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '导入失败，请检查文件格式');
    } finally {
      setImporting(false);
    }
  };

  const patch = (index: number, next: Partial<OpeningRow>) => {
    setRows((current) => current.map((row, i) => (i === index ? { ...row, ...next } : row)));
  };

  const patchByKey = (key: string, next: Partial<OpeningRow>) => {
    setRows((current) => current.map((row) => (row._key === key ? { ...row, ...next } : row)));
  };

  const removeByKey = (key: string) => {
    setRows((current) => current.filter((row) => row._key !== key));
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
      width: 125,
      render: (_: unknown, row: EditableRow) => row.code,
    },
    {
      title: '科目名称',
      width: 255,
      render: (_: unknown, row: EditableRow) => row.name,
    },
    {
      title: '方向',
      width: 65,
      align: 'center' as const,
      render: (_: unknown, row: EditableRow) => (
        <select
          value={(Number(row.debit) || 0) - (Number(row.credit) || 0) >= 0 ? '借' : '贷'}
          style={{ width: 52, height: 28, border: '1px solid #e5e6eb', borderRadius: 3 }}
          onChange={(e) => {
            const signed = (Number(row.debit) || 0) - (Number(row.credit) || 0);
            const amount = Math.abs(signed);
            patchByKey(row._key, e.target.value === '贷' ? { debit: 0, credit: amount } : { debit: amount, credit: 0 });
          }}
        >
          <option value="借">借</option>
          <option value="贷">贷</option>
        </select>
      ),
    },
    {
      title: '期初余额',
      width: 105,
      align: 'right' as const,
      render: (_: unknown, row: EditableRow) => (
        <InputNumber
          value={Math.abs((Number(row.debit) || 0) - (Number(row.credit) || 0))}
          min={0}
          precision={2}
          hideControl
          style={{ width: '100%' }}
          onChange={(value) => {
            const amount = Number(value) || 0;
            const isCredit = (Number(row.debit) || 0) - (Number(row.credit) || 0) < 0;
            patchByKey(row._key, isCredit ? { debit: 0, credit: amount } : { debit: amount, credit: 0 });
          }}
        />
      ),
    },
    {
      title: '本年累计借方',
      width: 105,
      align: 'right' as const,
      render: (_: unknown, row: EditableRow) => formatMoney(ytdMap.get(row.code)?.d || 0),
    },
    {
      title: '本年累计贷方',
      width: 105,
      align: 'right' as const,
      render: (_: unknown, row: EditableRow) => formatMoney(ytdMap.get(row.code)?.c || 0),
    },
    {
      title: '年初余额',
      width: 105,
      align: 'right' as const,
      render: (_: unknown, row: EditableRow) => {
        const v = yearBeginMap.get(row.code) || 0;
        return v ? formatMoney(Math.abs(v)) : '';
      },
    },
    {
      title: '',
      width: 50,
      render: (_: unknown, row: EditableRow) => (
        <Button type="text" status="danger" icon={<IconDelete />} onClick={() => removeByKey(row._key)} />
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
            <input
              ref={fileRef}
              type="file"
              accept=".xlsx,.csv"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importFile(file);
                event.target.value = '';
              }}
            />
            <Button icon={<IconDownload />} onClick={downloadTemplate}>
              下载模板
            </Button>
            <Button icon={<IconUpload />} loading={importing} onClick={() => fileRef.current?.click()}>
              导入期初
            </Button>

              <Button
                icon={<IconDownload />}
                onClick={() =>
                  downloadCsv(
                    `期初余额-${periodKey}.csv`,
                    ['编码', '名称', '借方', '贷方'],
                    rows
                      .filter((row) => Number(row.debit) || Number(row.credit))
                      .map((row) => [row.code, row.name, row.debit || 0, row.credit || 0])
                  )
                }
              >
                导出期初
              </Button>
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

        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', marginBottom: 12, alignItems: 'center' }}>
          <Input
            style={{ width: 240 }}
            value={keyword}
            onChange={setKeyword}
            placeholder="搜索科目编码或名称"
            allowClear
          />
          <Space>
            <Switch size="small" checked={onlyWithBalance} onChange={setOnlyWithBalance} />
            <Text type="secondary" style={{ fontSize: 12 }}>只看有余额的科目</Text>
          </Space>
          <Text type="secondary" style={{ fontSize: 12 }}>
            显示 {visibleRows.length} / {rows.length} 个
          </Text>
        </div>

        <Table
          data={visibleRows}
          columns={columns}
          rowKey="_key"
          pagination={{ pageSize: 50, sizeCanChange: false, showTotal: true }}
          border={false}
          scroll={{ x: 900 }}
        />
      </Card>
    </>
  );
}
