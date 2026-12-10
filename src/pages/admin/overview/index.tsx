import React, { useEffect, useState } from 'react';
import { Card, Grid, Statistic, Typography, Alert } from '@arco-design/web-react';
import { adminApi } from '@/utils/adminApi';

const { Row, Col } = Grid;

export default function AdminOverview() {
  const [stats, setStats] = useState({ users: 0, enterprises: 0, vouchers: 0 });
  const [error, setError] = useState('');

  useEffect(() => {
    adminApi
      .stats()
      .then(setStats)
      .catch((e) => setError(String(e.message || e)));
  }, []);

  return (
    <div style={{ padding: 20 }}>
      <Typography.Title heading={5}>平台概况</Typography.Title>
      {error && <Alert type="error" content={error} style={{ marginBottom: 16 }} />}
      <Row gutter={16}>
        <Col span={8}>
          <Card>
            <Statistic title="注册账号" value={stats.users} />
          </Card>
        </Col>
        <Col span={8}>
          <Card>
            <Statistic title="账套数量" value={stats.enterprises} />
          </Card>
        </Col>
        <Col span={8}>
          <Card>
            <Statistic title="凭证总数" value={stats.vouchers} />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
