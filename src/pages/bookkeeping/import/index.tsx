import React from 'react';
import { useHistory } from 'react-router-dom';
import { Button, Card, Grid, Table, Tag, Typography } from '@arco-design/web-react';
import { IconArrowRight, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

interface ImportEntry {
  key: string;
  title: string;
  desc: string;
  sources: string[];
  target: string;
  scope: '当前账套' | '新建账套';
  /** 是否已支持拖拽/多文件 */
  badge?: string;
}

const ENTRIES: ImportEntry[] = [
  {
    key: 'voucher',
    title: '导入凭证',
    desc: '把其他软件导出的凭证明细追加到当前账套，按凭证号自动去重，缺失科目自动补入',
    sources: ['日期 / 凭证号 / 摘要 / 科目代码 / 借 / 贷'],
    target: '/bookkeeping/ledger',
    scope: '当前账套',
    badge: '最常用',
  },
  {
    key: 'invoice',
    title: '导入发票',
    desc: '导入电子税务局导出的销项/进项发票明细，一个发票号合并多行，导入前先看会生成什么凭证',
    sources: ['发票号码 / 数电发票号码 / 开票日期 / 金额 / 税额 / 价税合计'],
    target: '/bookkeeping/invoices',
    scope: '当前账套',
  },
  {
    key: 'bank',
    title: '导入银行流水',
    desc: '导入银行对账单，按金额、收付方向、对方单位自动与凭证配对，找出一边有一边没有的账',
    sources: ['交易时间 / 转入金额 / 转出金额 / 对方单位 / 余额'],
    target: '/bookkeeping/bank',
    scope: '当前账套',
  },
  {
    key: 'opening',
    title: '导入期初余额',
    desc: '建账时录入启用期间的期初余额，导入后立即校验借贷是否平衡',
    sources: ['科目编码 / 科目名称 / 期初借方 / 期初贷方'],
    target: '/bookkeeping/opening',
    scope: '当前账套',
  },
  {
    key: 'migrate',
    title: '导入整套账套',
    desc: '从金蝶、用友等软件整体迁移：一次上传凭证、科目表、期初余额，直接建好一个新客户',
    sources: ['凭证 / 科目表 / 期初余额（可只传其中一部分）'],
    target: '/bookkeeping/migrate',
    scope: '新建账套',
    badge: '换软件首选',
  },
];

export default function DataImportPage() {
  const history = useHistory();
  const { enterprise, enterprises, allData, setEnterpriseId } = useEnterprise();

  const currentData = allData[enterprise.id];
  const stats = {
    invoices: currentData?.invoices?.length ?? 0,
    vouchers: currentData?.vouchers?.length ?? 0,
    accounts: currentData?.accounts?.length ?? 0,
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              数据导入
            </Title>
            <Text type="secondary">
              所有 Excel / CSV 导入入口都在这里。支持税务局导出的发票明细、银行导出的流水、其他财务软件导出的凭证与科目。
            </Text>
          </div>
          <div style={{ textAlign: 'right' }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              当前账套
            </Text>
            <div style={{ fontWeight: 600 }}>{enterprise.name}</div>
          </div>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Row gutter={16}>
          <Col span={8}>
            <Text type="secondary">本账套已有发票</Text>
            <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4 }}>{stats.invoices} 张</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">本账套已有凭证</Text>
            <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4 }}>{stats.vouchers} 张</div>
          </Col>
          <Col span={8}>
            <Text type="secondary">本账套科目数</Text>
            <div style={{ fontSize: 22, fontWeight: 600, marginTop: 4 }}>{stats.accounts} 个</div>
          </Col>
        </Row>
        {enterprises.length > 1 && (
          <div style={{ marginTop: 16 }}>
            <Text type="secondary" style={{ fontSize: 12 }}>
              要导入到别的客户？先在这里切换账套：
            </Text>
            <div style={{ marginTop: 8, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              {enterprises.map((item) => (
                <Button
                  key={item.id}
                  size="mini"
                  type={item.id === enterprise.id ? 'primary' : 'secondary'}
                  onClick={() => setEnterpriseId(item.id)}
                >
                  {item.name}
                </Button>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Table
          rowKey="key"
          pagination={false}
          data={ENTRIES}
          columns={[
            {
              title: '导入类型',
              dataIndex: 'title',
              width: 200,
              render: (title: string, row: ImportEntry) => (
                <div>
                  <div style={{ fontWeight: 600 }}>
                    {title}
                    {row.badge ? (
                      <Tag color="arcoblue" style={{ marginLeft: 8 }}>
                        {row.badge}
                      </Tag>
                    ) : null}
                  </div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {row.scope}
                  </Text>
                </div>
              ),
            },
            {
              title: '说明',
              dataIndex: 'desc',
              render: (desc: string, row: ImportEntry) => (
                <div>
                  <div>{desc}</div>
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    需要的列：{row.sources.join('、')}
                  </Text>
                </div>
              ),
            },
            {
              title: '',
              width: 130,
              render: (_: unknown, row: ImportEntry) => (
                <Button
                  type="text"
                  icon={<IconArrowRight />}
                  onClick={() => {
                    if (row.scope === '新建账套') history.push(row.target);
                    else history.push(row.target);
                  }}
                >
                  去导入
                </Button>
              ),
            },
          ]}
        />
      </Card>

      <Card style={{ marginTop: 16 }}>
        <Title heading={6} style={{ marginTop: 0 }}>
          导入前请确认
        </Title>
        <Text type="secondary" style={{ fontSize: 13 }}>
          <div>· 要导入到哪个账套：本页顶部的「当前账套」，需要时先切换。</div>
          <div>· 文件保持原始导出格式即可，不用改列名、不用删空行——系统会识别常见别名与合计行。</div>
          <div>· 导入前都会先给你看预览（新增多少、跳过多少、会生成什么），确认后才写入。</div>
          <div>· 同一份文件重复导入不会产生重复数据。</div>
        </Text>
        <div style={{ marginTop: 12 }}>
          <Button icon={<IconUpload />} type="primary" onClick={() => history.push('/bookkeeping/migrate')}>
            从其他软件整体迁移
          </Button>
        </div>
      </Card>
    </>
  );
}
