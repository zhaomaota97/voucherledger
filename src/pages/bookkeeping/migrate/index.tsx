import React, { useMemo, useRef, useState } from 'react';
import { useHistory } from 'react-router-dom';
import {
  Alert,
  Button,
  Card,
  Divider,
  Form,
  Input,
  Message,
  Radio,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { IconCheckCircle, IconUpload } from '@arco-design/web-react/icon';
import readXlsxFile from 'read-excel-file/browser';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { buildMigrationPlan, type MigrationPlan } from '@/bookkeeping/kingdeeImport';
import { splitCsv, type Cell } from '@/bookkeeping/invoiceRows';
import { formatMoney } from '@/bookkeeping/utils';
import type { TaxpayerType } from '@/bookkeeping/types';

const { Title, Text } = Typography;

type FileKind = 'voucher' | 'account' | 'opening';

const LABELS: Record<FileKind, { title: string; hint: string; required: boolean }> = {
  voucher: {
    title: '凭证明细',
    hint: '财务软件「查凭证 → 导出」得到的 Excel，一行一条分录（可多个月份分别导出后合并）',
    required: true,
  },
  account: {
    title: '科目表',
    hint: '「设置 → 科目 → 导出」。不选则按凭证里出现的科目自动生成',
    required: false,
  },
  opening: {
    title: '期初余额',
    hint: '「设置 → 财务初始余额 → 导出」或科目余额表。不选则首个凭证月份期初为 0',
    required: false,
  },
};

async function readTable(file: File): Promise<Cell[][]> {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return splitCsv(await file.text());
  const rows = (await readXlsxFile(file)) as unknown as Cell[][];
  return rows;
}

export default function MigratePage() {
  const { enterprises, importEnterprise } = useEnterprise();
  const history = useHistory();
  const [plan, setPlan] = useState<MigrationPlan | null>(null);
  const [fileNames, setFileNames] = useState<Record<FileKind, string>>({
    voucher: '',
    account: '',
    opening: '',
  });
  const [parsing, setParsing] = useState(false);
  /** 已解析的表格数据，按文件类型缓存 */
  const [tables, setTables] = useState<Record<FileKind, Cell[][]>>({
    voucher: [],
    account: [],
    opening: [],
  });
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [taxNo, setTaxNo] = useState('');
  const [taxpayerType, setTaxpayerType] = useState<TaxpayerType>('small');
  const refs = {
    voucher: useRef<HTMLInputElement>(null),
    account: useRef<HTMLInputElement>(null),
    opening: useRef<HTMLInputElement>(null),
  };

  const pick = (kind: FileKind) => refs[kind].current?.click();

  const handleFiles = async (kind: FileKind, files: FileList | null) => {
    if (!files || !files.length) return;
    setParsing(true);
    try {
      const rows: Cell[][] = [];
      const names: string[] = [];
      // 凭证明细可能是多个月份的多个文件，合并到一起（只保留一份表头）
      for (const file of Array.from(files)) {
        const table = await readTable(file);
        names.push(file.name);
        if (kind === 'voucher' && rows.length) rows.push(...table.slice(1));
        else rows.push(...table);
      }

      const next: Record<FileKind, Cell[][]> = { ...tables, [kind]: rows };
      setTables(next);
      setFileNames((current) => ({ ...current, [kind]: names.join('、') }));

      const built = buildMigrationPlan({
        voucherRows: next.voucher,
        accountRows: next.account,
        openingRows: next.opening,
      });
      setPlan(built);
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '解析失败，请检查文件格式');
    } finally {
      setParsing(false);
    }
  };

  const periods = plan ? plan.periods : [];
  const rangeText = useMemo(() => {
    if (!periods.length) return '—';
    return periods.length === 1 ? periods[0] : `${periods[0]} ~ ${periods[periods.length - 1]}`;
  }, [periods]);

  const submit = () => {
    if (!plan || !plan.vouchers.length) {
      Message.warning('请先选择凭证明细文件');
      return;
    }
    if (!name.trim()) {
      Message.warning('请填写客户名称');
      return;
    }
    if (plan.unbalanced.length) {
      Message.error('存在借贷不平的凭证，请先修正源文件');
      return;
    }

    const id = `mig-${Date.now().toString(36)}`;
    const startPeriod = periods[0] || '2026-01';
    const newEnterprise = {
      id,
      name: name.trim(),
      shortName: (shortName.trim() || name.trim()).slice(0, 12),
      taxNo: taxNo.trim(),
      period: startPeriod.replace('-', '年') + '月',
      standard: '小企业会计准则',
      taxpayerType,
    };

    importEnterprise({
      ...newEnterprise,
      vouchers: plan.vouchers,
      accounts: plan.accounts,
      openings: periods.length ? { [periods[0]]: plan.opening } : {},
    });
    Message.success(`已导入 ${plan.vouchers.length} 张凭证，账套「${newEnterprise.name}」已创建`);
    history.push('/bookkeeping/ledger');
  };

  const { addEnterprise } = useEnterprise();

  return (
    <>
      <Card>
        <Title heading={5} style={{ margin: 0 }}>
          导入外部账套
        </Title>
        <Text type="secondary">
          从其他财务软件（金蝶、用友等）迁移账套：上传凭证、科目表、期初余额，系统自动识别并建账。
        </Text>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Space direction="vertical" size={14} style={{ width: '100%' }}>
          {(Object.keys(LABELS) as FileKind[]).map((kind) => (
            <div key={kind} style={{ display: 'flex', gap: 16, alignItems: 'flex-start' }}>
              <div style={{ width: 110 }}>
                <Text bold>{LABELS[kind].title}</Text>
                {LABELS[kind].required ? <Tag color="orange" style={{ marginLeft: 4 }}>必填</Tag> : null}
              </div>
              <div style={{ flex: 1 }}>
                <Space>
                  <input
                    ref={refs[kind]}
                    type="file"
                    accept=".xlsx,.csv"
                    multiple={kind === 'voucher'}
                    style={{ display: 'none' }}
                    onChange={(event) => {
                      void handleFiles(kind, event.target.files);
                      event.target.value = '';
                    }}
                  />
                  <Button size="small" icon={<IconUpload />} loading={parsing} onClick={() => pick(kind)}>
                    选择文件
                  </Button>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {fileNames[kind] || LABELS[kind].hint}
                  </Text>
                </Space>
              </div>
            </div>
          ))}
        </Space>
      </Card>

      {plan && (
        <Card style={{ marginTop: 16 }}>
          <Title heading={6} style={{ marginTop: 0 }}>
            识别结果
          </Title>
          <Table
            rowKey="label"
            pagination={false}
            size="small"
            data={[
              { label: '凭证张数', value: `${plan.vouchers.length} 张` },
              { label: '分录条数', value: `${plan.lines} 条` },
              { label: '涉及期间', value: rangeText },
              { label: '科目数量', value: `${plan.accounts.length} 个${plan.accountsDerived ? '（由凭证反推）' : ''}` },
              {
                label: '期初余额',
                value: plan.hasOpening
                  ? `借 ${formatMoney(plan.openingDebit)} / 贷 ${formatMoney(plan.openingCredit)} ${
                      plan.openingBalanced ? '✅ 平衡' : '❌ 不平'
                    }`
                  : '未提供（首个凭证月份期初为 0）',
              },
              {
                label: '数据校验',
                value: plan.unbalanced.length ? `❌ ${plan.unbalanced.length} 张凭证借贷不平` : '✅ 全部凭证借贷平衡',
              },
            ]}
            columns={[
              { title: '项目', dataIndex: 'label', width: 140 },
              { title: '结果', dataIndex: 'value' },
            ]}
          />

          {plan.issues.length > 0 && (
            <Alert
              style={{ marginTop: 12 }}
              type="warning"
              content={
                <div>
                  {plan.issues.map((issue) => (
                    <div key={issue}>· {issue}</div>
                  ))}
                </div>
              }
            />
          )}
        </Card>
      )}

      {plan && plan.vouchers.length > 0 && (
        <Card style={{ marginTop: 16 }}>
          <Title heading={6} style={{ marginTop: 0 }}>
            客户信息
          </Title>
          <Form layout="vertical" style={{ maxWidth: 560 }}>
            <Form.Item label="客户名称" required>
              <Input value={name} onChange={setName} placeholder="如：沈阳市于洪区某某信息咨询中心" />
            </Form.Item>
            <Form.Item label="简称">
              <Input value={shortName} onChange={setShortName} placeholder="用于列表展示，留空取名称前 12 字" />
            </Form.Item>
            <Form.Item label="税号">
              <Input value={taxNo} onChange={setTaxNo} placeholder="统一社会信用代码" />
            </Form.Item>
            <Form.Item label="纳税人类型">
              <Radio.Group type="button" value={taxpayerType} onChange={setTaxpayerType}>
                <Radio value="small">小规模纳税人</Radio>
                <Radio value="general">一般纳税人</Radio>
              </Radio.Group>
            </Form.Item>
          </Form>
          <Divider style={{ margin: '8px 0 16px' }} />
          <Space>
            <Button
              type="primary"
              icon={<IconCheckCircle />}
              disabled={!plan.vouchers.length || plan.unbalanced.length > 0}
              onClick={submit}
            >
              确认导入并建账
            </Button>
            <Text type="secondary" style={{ fontSize: 12 }}>
              导入会新建一个账套，不影响已有客户（当前 {enterprises.length} 个）
            </Text>
          </Space>
        </Card>
      )}
    </>
  );
}
