import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Divider,
  Form,
  Grid,
  Input,
  Message,
  Space,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { getToken, getUser, setUser } from '@/utils/auth';

const { Row, Col } = Grid;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getToken();
  const res = await fetch(`/api/auth${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    let msg = text;
    try {
      const j = JSON.parse(text);
      msg = j.detail || j.msg || text;
    } catch {
      /* keep raw */
    }
    throw new Error(msg || `请求失败 (${res.status})`);
  }
  return text ? (JSON.parse(text) as T) : ({} as T);
}

export default function UserSetting() {
  const [profileForm] = Form.useForm();
  const [pwdForm] = Form.useForm();
  const [saving, setSaving] = useState(false);
  const [changing, setChanging] = useState(false);
  const [me, setMe] = useState(() => getUser());

  useEffect(() => {
    call<any>('/me')
      .then((res) => {
        const user = res.user || res;
        setMe(user);
        setUser(user);
        profileForm.setFieldsValue({ display_name: user.display_name || '' });
      })
      .catch(() => {
        profileForm.setFieldsValue({ display_name: me?.display_name || '' });
      });
  }, []);

  const saveProfile = async () => {
    const values = await profileForm.validate();
    setSaving(true);
    try {
      const res = await call<{ user: any }>('/profile', {
        method: 'PUT',
        body: JSON.stringify({ display_name: values.display_name }),
      });
      setUser(res.user);
      setMe(res.user);
      Message.success('资料已保存');
      // 让顶部下拉立刻显示新名字
      window.setTimeout(() => window.location.reload(), 400);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setSaving(false);
    }
  };

  const changePassword = async () => {
    const values = await pwdForm.validate();
    if (values.new_password !== values.confirm_password) {
      Message.error('两次输入的新密码不一致');
      return;
    }
    setChanging(true);
    try {
      await call('/change-password', {
        method: 'POST',
        body: JSON.stringify({
          old_password: values.old_password,
          new_password: values.new_password,
        }),
      });
      Message.success('密码已修改，请重新登录');
      pwdForm.resetFields();
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setChanging(false);
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>用户设置</Typography.Title>
      <Typography.Text type="secondary">
        这里修改的是本系统账号（不是账无忧账号）。
      </Typography.Text>

      <Card style={{ marginTop: 16 }} title="账号信息">
        <Row gutter={16}>
          <Col span={8}>
            <div style={{ color: '#86909c', fontSize: 12 }}>登录账号</div>
            <div style={{ fontSize: 16, marginTop: 4 }}>{me?.account || '-'}</div>
          </Col>
          <Col span={8}>
            <div style={{ color: '#86909c', fontSize: 12 }}>角色</div>
            <div style={{ marginTop: 4 }}>
              {me?.role === 'admin' ? (
                <Tag color="arcoblue">管理员</Tag>
              ) : (
                <Tag>普通用户</Tag>
              )}
            </div>
          </Col>
          <Col span={8}>
            <div style={{ color: '#86909c', fontSize: 12 }}>状态</div>
            <div style={{ marginTop: 4 }}>
              {me?.status === 'active' ? (
                <Tag color="green">正常</Tag>
              ) : (
                <Tag color="red">{me?.status || '未知'}</Tag>
              )}
            </div>
          </Col>
        </Row>
      </Card>

      <Card style={{ marginTop: 16 }} title="基本资料">
        <Form form={profileForm} layout="vertical" style={{ maxWidth: 480 }}>
          <Form.Item
            label="显示名称"
            field="display_name"
            rules={[{ required: true, message: '请填写显示名称' }]}
          >
            <Input placeholder="例如：李会计" maxLength={32} showWordLimit />
          </Form.Item>
          <Button type="primary" loading={saving} onClick={saveProfile}>
            保存资料
          </Button>
        </Form>
      </Card>

      <Card style={{ marginTop: 16 }} title="修改密码">
        <Form form={pwdForm} layout="vertical" style={{ maxWidth: 480 }}>
          <Form.Item
            label="原密码"
            field="old_password"
            rules={[{ required: true, message: '请输入原密码' }]}
          >
            <Input.Password placeholder="当前密码" />
          </Form.Item>
          <Form.Item
            label="新密码"
            field="new_password"
            rules={[
              { required: true, message: '请输入新密码' },
              { minLength: 6, message: '至少 6 位' },
            ]}
          >
            <Input.Password placeholder="至少 6 位" />
          </Form.Item>
          <Form.Item
            label="确认新密码"
            field="confirm_password"
            rules={[{ required: true, message: '请再次输入新密码' }]}
          >
            <Input.Password placeholder="再输入一次" />
          </Form.Item>
          <Space>
            <Button type="primary" loading={changing} onClick={changePassword}>
              修改密码
            </Button>
            <Button onClick={() => pwdForm.resetFields()}>重置</Button>
          </Space>
        </Form>
      </Card>
    </div>
  );
}
