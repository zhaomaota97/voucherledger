import React, { useEffect, useState } from 'react';
import { Alert, Button, Card, Form, InputNumber, Message, Radio, Select, Switch, Typography } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';

/** 对应账簿「设置 → 套打模版」：控制凭证/账簿打印的纸张与版式 */
export default function PrintTemplatePage() {
  const [config, setConfig] = useState<any>({
    paper: 'A4',
    perPage: 2,
    showChinese: true,
    font: '宋体',
    margin: 10,
  });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    (enterpriseApi as any)
      .printTemplates()
      .then((res: any) => res.config && setConfig(res.config))
      .catch((e: any) => setError(String(e.message || e)));
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await (enterpriseApi as any).savePrintTemplates(config);
      Message.success('已保存打印版式');
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>套打模版</Typography.Title>
      <Typography.Text type="secondary">
        对应账簿「设置 → 套打模版」：决定凭证与账簿的打印纸张、每页张数、字体与是否打印金额大写。
      </Typography.Text>
      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12, maxWidth: 720 }}>
        <Form layout="horizontal" labelCol={{ span: 5 }} wrapperCol={{ span: 18 }}>
          <Form.Item label="打印纸张">
            <Radio.Group value={config.paper} onChange={(v) => setConfig({ ...config, paper: v })}>
              <Radio value="A4">A4 凭证纸</Radio>
              <Radio value="241x140">241×140 针式</Radio>
              <Radio value="210x297">210×297 账簿</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item label="每页凭证数">
            <InputNumber
              value={config.perPage}
              min={1}
              max={6}
              onChange={(v) => setConfig({ ...config, perPage: Number(v) || 1 })}
            />
          </Form.Item>
          <Form.Item label="打印金额大写">
            <Switch checked={config.showChinese} onChange={(v) => setConfig({ ...config, showChinese: v })} />
          </Form.Item>
          <Form.Item label="字体">
            <Select
              value={config.font}
              onChange={(v) => setConfig({ ...config, font: v })}
              options={['宋体', '仿宋', '楷体', '黑体'].map((f) => ({ label: f, value: f }))}
              style={{ width: 160 }}
            />
          </Form.Item>
          <Form.Item label="页边距(mm)">
            <InputNumber
              value={config.margin}
              min={0}
              max={40}
              onChange={(v) => setConfig({ ...config, margin: Number(v) || 0 })}
            />
          </Form.Item>
          <Form.Item label="">
            <Button type="primary" loading={saving} onClick={save}>
              保存
            </Button>
          </Form.Item>
        </Form>
      </Card>
    </div>
  );
}
