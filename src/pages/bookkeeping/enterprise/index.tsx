import React, { useState } from 'react';
import { useHistory } from 'react-router-dom';
import {
  Button,
  Card,
  DatePicker,
  Descriptions,
  Form,
  Input,
  Message,
  Radio,
  Select,
  Space,
  Steps,
  Typography,
} from '@arco-design/web-react';
import { IconArrowLeft, IconCheck, IconPlus } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import type { TaxpayerType } from '@/bookkeeping/types';

const { Title, Text } = Typography;
const { MonthPicker } = DatePicker;
const Step = Steps.Step;

interface FormValues {
  name: string;
  shortName?: string;
  taxNo?: string;
  taxpayerType: TaxpayerType;
  standard: string;
  period: string;
}

/** '2026-11' → '2026年11月' */
const toPeriod = (value: string) => {
  if (!value) return '';
  const [year, month] = value.split('-');
  return `${year}年${Number(month)}月`;
};

/** 默认启用期间取当前月份，而不是写死某一个月 */
const defaultStartPeriod = (() => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
})();

export default function NewEnterprisePage() {
  const { addEnterprise } = useEnterprise();
  const history = useHistory();
  const [form] = Form.useForm<FormValues>();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<FormValues | null>(null);

  const next = async () => {
    try {
      const result = await form.validate();
      setValues(result as FormValues);
      setStep(1);
    } catch {
      // 校验失败时 Arco 会在表单上标红
    }
  };

  const create = () => {
    if (!values) return;
    const created = addEnterprise({
      name: values.name,
      shortName: values.shortName || '',
      taxNo: values.taxNo || '',
      taxpayerType: values.taxpayerType,
      standard: values.standard,
      period: toPeriod(values.period),
    });
    Message.success(`已创建客户「${created.shortName}」，下一步录入期初余额`);
    history.push('/bookkeeping/opening');
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              新建客户
            </Title>
            <Text type="secondary">
              一个客户对应一个账套：独立的科目、期初、凭证和报表。建账后不影响其他客户。
            </Text>
          </div>
          <Button icon={<IconArrowLeft />} onClick={() => history.push('/bookkeeping/ledger')}>
            返回
          </Button>
        </div>
        <div style={{ marginTop: 20, maxWidth: 720 }}>
          <Steps current={step} style={{ marginBottom: 24 }}>
            <Step title="基本信息" description="公司与期间" />
            <Step title="确认建账" description="创建后录期初" />
          </Steps>
        </div>
      </Card>

      <Card style={{ marginTop: 16 }}>
        {step === 0 && (
          <>
            <Form
              form={form}
              layout="vertical"
              initialValues={{
                taxpayerType: 'general',
                standard: '小企业会计准则',
                period: defaultStartPeriod,
              }}
            >
              <Form.Item
                label="公司名称"
                field="name"
                rules={[{ required: true, message: '请填写公司名称' }]}
              >
                <Input placeholder="如：杭州某某科技有限公司" />
              </Form.Item>
              <Form.Item label="简称" field="shortName" extra="用于切换器与导出文件名，留空自动取前四个字">
                <Input placeholder="如：某某科技" />
              </Form.Item>
              <Form.Item label="统一社会信用代码" field="taxNo">
                <Input placeholder="如：91330106MA2B0X8L2Q" />
              </Form.Item>
              <Form.Item label="纳税人类型" field="taxpayerType" rules={[{ required: true }]}>
                <Radio.Group type="button">
                  <Radio value="general">一般纳税人</Radio>
                  <Radio value="small">小规模纳税人</Radio>
                </Radio.Group>
              </Form.Item>
              <Form.Item label="会计准则" field="standard" rules={[{ required: true }]}>
                <Select
                  options={[
                    { label: '小企业会计准则', value: '小企业会计准则' },
                    { label: '企业会计准则', value: '企业会计准则' },
                  ]}
                />
              </Form.Item>
              <Form.Item
                label="启用期间"
                field="period"
                rules={[{ required: true, message: '请选择启用期间' }]}
                extra="从哪个月开始做账；期初余额就是该期间月初的余额"
              >
                <MonthPicker format="YYYY-MM" style={{ width: 220 }} />
              </Form.Item>
            </Form>
            <Space>
              <Button type="primary" onClick={next}>
                下一步
              </Button>
            </Space>
          </>
        )}

        {step === 1 && values && (
          <>
            <Descriptions
              column={2}
              title="确认建账信息"
              data={[
                { label: '公司名称', value: values.name },
                { label: '简称', value: values.shortName || values.name.slice(0, 4) },
                { label: '统一社会信用代码', value: values.taxNo || '—' },
                {
                  label: '纳税人类型',
                  value: values.taxpayerType === 'general' ? '一般纳税人' : '小规模纳税人',
                },
                { label: '会计准则', value: values.standard },
                { label: '启用期间', value: toPeriod(values.period) },
              ]}
            />
            <div style={{ marginTop: 20, padding: 14, background: '#f7f8fa', borderRadius: 6 }}>
              <Text type="secondary">
                创建后会切换到新客户，并带你进入「期初余额」页。科目结构已经按小企业会计准则预置好，
                金额填 0 即可，等建账完成后逐项录入；借贷平衡后才能正常出报表。
              </Text>
            </div>
            <Space style={{ marginTop: 20 }}>
              <Button icon={<IconArrowLeft />} onClick={() => setStep(0)}>
                上一步
              </Button>
              <Button type="primary" icon={<IconPlus />} onClick={create}>
                创建并录入期初
              </Button>
            </Space>
          </>
        )}
      </Card>
    </>
  );
}
