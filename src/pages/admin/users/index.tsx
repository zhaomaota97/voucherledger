import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Input,
  Message,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { adminApi } from '@/utils/adminApi';

interface UserRow {
  id: number;
  account: string;
  display_name: string;
  role: string;
  status: string;
  enterprises: number;
  last_login_at: string | null;
  created_at: string | null;
}

export default function AdminUsers() {
  const [rows, setRows] = useState<UserRow[]>([]);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    adminApi
      .users()
      .then((res) => setRows(res.items as UserRow[]))
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const patch = async (id: number, body: Record<string, unknown>) => {
    try {
      await adminApi.patchUser(id, body);
      Message.success('已更新');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const columns = [
    { title: 'ID', dataIndex: 'id', width: 60 },
    { title: '账号', dataIndex: 'account' },
    { title: '显示名', dataIndex: 'display_name' },
    {
      title: '角色',
      dataIndex: 'role',
      render: (role: string) =>
        role === 'admin' ? <Tag color="arcoblue">管理员</Tag> : <Tag>普通用户</Tag>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      render: (status: string) =>
        status === 'active' ? <Tag color="green">正常</Tag> : <Tag color="red">已禁用</Tag>,
    },
    { title: '账套数', dataIndex: 'enterprises' },
    { title: '最近登录', dataIndex: 'last_login_at' },
    {
      title: '操作',
      render: (_: unknown, record: UserRow) => (
        <Space>
          <Button
            size="mini"
            onClick={() =>
              patch(record.id, { status: record.status === 'active' ? 'disabled' : 'active' })
            }
          >
            {record.status === 'active' ? '禁用' : '启用'}
          </Button>
          <Button
            size="mini"
            onClick={() =>
              patch(record.id, { role: record.role === 'admin' ? 'user' : 'admin' })
            }
          >
            {record.role === 'admin' ? '降为普通' : '设为管理员'}
          </Button>
        </Space>
      ),
    },
  ];

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>用户管理</Typography.Title>
      {error && <Alert type="error" content={error} style={{ marginBottom: 12 }} />}
      <Card>
        <Table
          rowKey="id"
          loading={loading}
          columns={columns}
          data={rows}
          pagination={false}
          scroll={{ x: 900 }}
        />
      </Card>
      <Card style={{ marginTop: 16 }} title="重置密码">
        <ResetPassword onDone={load} />
      </Card>
    </div>
  );
}

function ResetPassword({ onDone }: { onDone: () => void }) {
  const [id, setId] = useState('');
  const [pwd, setPwd] = useState('');
  return (
    <Space>
      <Input
        style={{ width: 120 }}
        placeholder="用户 ID"
        value={id}
        onChange={setId}
      />
      <Input.Password
        style={{ width: 220 }}
        placeholder="新密码（至少 6 位）"
        value={pwd}
        onChange={setPwd}
      />
      <Button
        type="primary"
        disabled={!id || pwd.length < 6}
        onClick={async () => {
          try {
            await adminApi.patchUser(Number(id), { new_password: pwd });
            Message.success('密码已重置');
            setId('');
            setPwd('');
            onDone();
          } catch (e) {
            Message.error(String((e as Error).message));
          }
        }}
      >
        重置
      </Button>
    </Space>
  );
}
