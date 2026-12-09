import React from 'react';
import { Alert, Card, Grid, Space, Steps, Tag, Typography } from '@arco-design/web-react';

const { Title, Text } = Typography;
const { Row, Col } = Grid;

/** Arco 设计变量对应的中性色 / 主色，保持克制、清晰 */
const COLOR = {
  primary: '#165DFF',
  primaryLight: '#E8F3FF',
  text: '#1D2129',
  textSecondary: '#4E5969',
  textMuted: '#86909C',
  border: '#E5E6EB',
};

/* ------------------------------ 流程图几何参数 ------------------------------ */

const STAGE_WIDTH = 208;
const STAGE_GAP = 35;
const STAGE_LEFT = 10;
const STAGE_TOP = 10;
const STAGE_HEIGHT = 178;
const STAGE_ARROW_Y = STAGE_TOP + STAGE_HEIGHT / 2;
const BAND_TOP = 218;
const BAND_HEIGHT = 62;
const BUS_Y = 302;
const OUTPUT_TOP = 330;
const OUTPUT_HEIGHT = 112;
const STAGE_COUNT = 5;

const stageX = (index: number) => STAGE_LEFT + index * (STAGE_WIDTH + STAGE_GAP);
const stageCenter = (index: number) => stageX(index) + STAGE_WIDTH / 2;
const stageCenters = Array.from({ length: STAGE_COUNT }, (_, index) => stageCenter(index));

const stages = [
  {
    title: '输入',
    lines: ['电子税务局导出 Excel', '销项票 / 进项票', '口头记账（无票业务）'],
  },
  {
    title: '发票池',
    lines: ['字段映射 → 清洗 → 去重', '一个发票号 = 一张发票', '多行明细自动合并', '唯一键 = 数电 20 位号码'],
  },
  {
    title: '模板引擎',
    lines: ['每个模板 = 一条规则', '按优先级命中唯一模板', '一个模板可合并 N 张发票', '无票业务走口头模板'],
  },
  {
    title: '记账凭证',
    lines: ['分录：科目 / 借 / 贷', '凭证 ⇄ 发票绑定成组', '台账 = 凭证组的集合', '类型：普通、结转、红字'],
  },
  {
    title: '期末结转',
    lines: ['依据本月全部凭证', '公开的固定公式', '按依赖顺序执行', '结果仍是凭证'],
  },
];

const outputs = [
  { title: '科目余额表', description: '期初 + 发生 = 期末' },
  { title: '总账', description: '按科目汇总' },
  { title: '明细账', description: '逐笔分录' },
  { title: '资产负债表', description: '资产 = 负债 + 权益' },
  { title: '利润表', description: '本期 + 本年累计' },
];

const constraints = [
  {
    index: '01',
    title: '一张凭证只由一个模板生成',
    description: '除红冲外没有手工拼分录，凭证的每一行都能追溯到模板规则。',
  },
  {
    index: '02',
    title: '一张发票只进一组凭证',
    description: '唯一键先查重，同一张发票不会被重复生成，也不会跨凭证组复用。',
  },
  {
    index: '03',
    title: '凭证必带类型',
    description: '普通 / 结转 / 红字。利润表只汇总普通凭证的损益发生额，否则结转会把损益科目结平。',
  },
];

const closingSteps = [
  { title: '转出未交增值税', description: '销项 − 进项 − 上期留抵' },
  { title: '计提附加税', description: '基数是上一步的应交增值税' },
  { title: '结转损益', description: '收入、成本费用转入本年利润，得出利润总额' },
  { title: '计提所得税', description: '季末按利润总额计提' },
  { title: '再结转损益', description: '把所得税费用也结平' },
];

/* ------------------------------ 内联 SVG 流程图 ------------------------------ */

function FlowDiagram() {
  return (
    <svg
      viewBox="0 0 1200 454"
      width="100%"
      style={{ display: 'block', height: 'auto', fontFamily: 'inherit' }}
      role="img"
      aria-label="业务流程图：输入、发票池、模板引擎、记账凭证、期末结转，经分录流水派生五张账簿报表"
    >
      <defs>
        <marker
          id="blueprint-arrow"
          markerWidth="10"
          markerHeight="10"
          refX="10"
          refY="5"
          orient="auto"
          markerUnits="userSpaceOnUse"
        >
          <path d="M 0 0 L 10 5 L 0 10 Z" fill={COLOR.primary} />
        </marker>
      </defs>

      {/* 五个环节 */}
      {stages.map((stage, index) => {
        const x = stageX(index);
        return (
          <g key={stage.title}>
            <rect
              x={x}
              y={STAGE_TOP}
              width={STAGE_WIDTH}
              height={STAGE_HEIGHT}
              rx={8}
              fill="#FFFFFF"
              stroke={COLOR.border}
            />
            <line
              x1={x + 12}
              y1={STAGE_TOP}
              x2={x + STAGE_WIDTH - 12}
              y2={STAGE_TOP}
              stroke={COLOR.primary}
              strokeWidth={3}
              strokeLinecap="round"
            />
            <circle cx={x + 26} cy={STAGE_TOP + 30} r={11} fill={COLOR.primary} />
            <text
              x={x + 26}
              y={STAGE_TOP + 34}
              textAnchor="middle"
              fontSize={12}
              fontWeight={700}
              fill="#FFFFFF"
            >
              {index + 1}
            </text>
            <text x={x + 46} y={STAGE_TOP + 35} fontSize={15} fontWeight={600} fill={COLOR.text}>
              {stage.title}
            </text>
            {stage.lines.map((text, lineIndex) => {
              const baseline = STAGE_TOP + 64 + lineIndex * 24;
              return (
                <g key={text}>
                  <circle cx={x + 24} cy={baseline - 4} r={2} fill={COLOR.textMuted} />
                  <text x={x + 34} y={baseline} fontSize={11.5} fill={COLOR.textSecondary}>
                    {text}
                  </text>
                </g>
              );
            })}
          </g>
        );
      })}

      {/* 环节之间的箭头 */}
      {stages.slice(0, -1).map((stage, index) => (
        <line
          key={`arrow-${stage.title}`}
          x1={stageX(index) + STAGE_WIDTH + 6}
          y1={STAGE_ARROW_Y}
          x2={stageX(index + 1) - 8}
          y2={STAGE_ARROW_Y}
          stroke={COLOR.primary}
          strokeWidth={1.5}
          markerEnd="url(#blueprint-arrow)"
        />
      ))}

      {/* 分录流水横带：唯一事实来源 */}
      <rect
        x={STAGE_LEFT}
        y={BAND_TOP}
        width={1200 - STAGE_LEFT * 2}
        height={BAND_HEIGHT}
        rx={8}
        fill={COLOR.primaryLight}
        stroke={COLOR.primary}
        strokeDasharray="6 5"
      />
      <text
        x={600}
        y={BAND_TOP + 26}
        textAnchor="middle"
        fontSize={15}
        fontWeight={600}
        fill={COLOR.primary}
      >
        分录流水 · 唯一事实来源
      </text>
      <text x={600} y={BAND_TOP + 48} textAnchor="middle" fontSize={12} fill={COLOR.textSecondary}>
        期初余额 + 本期全部分录，账簿和报表都从这里算出来
      </text>

      {/* 总线：分录流水向下分叉到五个输出 */}
      <line x1={600} y1={BAND_TOP + BAND_HEIGHT} x2={600} y2={BUS_Y} stroke={COLOR.primary} strokeWidth={1.5} />
      <line
        x1={stageCenters[0]}
        y1={BUS_Y}
        x2={stageCenters[stageCenters.length - 1]}
        y2={BUS_Y}
        stroke={COLOR.primary}
        strokeWidth={1.5}
      />
      <text x={1180} y={BUS_Y - 8} textAnchor="end" fontSize={11} fill={COLOR.textMuted}>
        账簿 / 报表输出
      </text>
      {stageCenters.map((center) => (
        <g key={`output-connector-${center}`}>
          <line x1={center} y1={BUS_Y} x2={center} y2={OUTPUT_TOP} stroke={COLOR.primary} strokeWidth={1.5} />
          <circle cx={center} cy={BUS_Y} r={2.5} fill={COLOR.primary} />
        </g>
      ))}

      {/* 五个输出 */}
      {outputs.map((output, index) => {
        const x = stageX(index);
        return (
          <g key={output.title}>
            <rect
              x={x}
              y={OUTPUT_TOP}
              width={STAGE_WIDTH}
              height={OUTPUT_HEIGHT}
              rx={8}
              fill="#FFFFFF"
              stroke={COLOR.border}
            />
            <text
              x={x + STAGE_WIDTH / 2}
              y={OUTPUT_TOP + 42}
              textAnchor="middle"
              fontSize={13.5}
              fontWeight={600}
              fill={COLOR.text}
            >
              {output.title}
            </text>
            <text
              x={x + STAGE_WIDTH / 2}
              y={OUTPUT_TOP + 68}
              textAnchor="middle"
              fontSize={11.5}
              fill={COLOR.textMuted}
            >
              {output.description}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/* ------------------------------ 页面 ------------------------------ */

export default function BlueprintPage() {
  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 24, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              业务全景
            </Title>
            <Text type="secondary">
              从原始发票到账簿报表的完整链路：输入 → 发票池 → 模板引擎 → 记账凭证 → 期末结转
            </Text>
          </div>
          <Space size={8}>
            <Tag color="arcoblue">核心说明</Tag>
            <Tag>唯一事实来源：分录流水</Tag>
          </Space>
        </div>
        <Alert
          style={{ marginTop: 16 }}
          type="info"
          showIcon
          content="所有账簿与报表都是「分录流水」的投影：系统不直接拿发票算账，而是先把发票变成凭证与分录，再从分录计算余额、账簿和报表。"
        />
      </Card>

      <Card style={{ marginTop: 16 }}>
        <FlowDiagram />
      </Card>

      <div style={{ marginTop: 24 }}>
        <Title heading={5} style={{ margin: 0 }}>
          三条硬约束
        </Title>
        <Text type="secondary">这三条是数据一致性的底线，任何业务规则都不能突破。</Text>
        <Row gutter={16} style={{ marginTop: 12 }}>
          {constraints.map((item) => (
            <Col span={8} key={item.index}>
              <Card bodyStyle={{ padding: 20 }} style={{ height: '100%' }}>
                <Tag color="arcoblue">约束 {item.index}</Tag>
                <Title heading={6} style={{ margin: '12px 0 8px' }}>
                  {item.title}
                </Title>
                <Text type="secondary">{item.description}</Text>
              </Card>
            </Col>
          ))}
        </Row>
      </div>

      <Card style={{ marginTop: 24 }}>
        <div style={{ marginBottom: 24 }}>
          <Title heading={5} style={{ margin: 0 }}>
            期末结转的五步
          </Title>
          <Text type="secondary">按依赖顺序执行，每一步的结果仍然是一张结转凭证，进入分录流水。</Text>
        </div>
        <Steps current={0} labelPlacement="vertical">
          {closingSteps.map((step) => (
            <Steps.Step key={step.title} title={step.title} description={step.description} />
          ))}
        </Steps>
      </Card>
    </>
  );
}
