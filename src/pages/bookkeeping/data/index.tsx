import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Button, Card, Descriptions, Grid, Message, Modal, Space, Statistic, Table, Typography } from '@arco-design/web-react';
import { IconDownload, IconRefresh, IconUpload } from '@arco-design/web-react/icon';
import { useEnterprise } from '@/bookkeeping/enterprise';
import { exportStateText, importStateText, stateSummary } from '@/bookkeeping/storage';
import { backupFileName, downloadText } from '@/bookkeeping/export';
import { IconHistory } from '@arco-design/web-react/icon';
import { createBackup, fetchBackup, listBackups, type BackupInfo } from '@/bookkeeping/remote';

const { Title, Text } = Typography;
const { Row, Col: ColItem } = Grid;

export default function DataPage() {
  const { enterprise, enterprises, allData, scope, enterpriseId, restoreData, resetToSeed, savedAt, storageMode, cacheStatus, cacheBytes } = useEnterprise();
  const fileRef = useRef<HTMLInputElement>(null);

  const state = useMemo(
    () => ({
      scope,
      enterpriseId,
      dataByEnterprise: allData,
      enterprises,
    }),
    [scope, enterpriseId, allData, enterprises]
  );

  const summary = useMemo(() => stateSummary({ ...state, version: 1, savedAt }), [state, savedAt]);

  const [backups, setBackups] = useState<BackupInfo[]>([]);
  const [backingUp, setBackingUp] = useState(false);

  /** 立即生成一份备份（服务端不节流） */
  const manualBackup = async () => {
    setBackingUp(true);
    try {
      const name = await createBackup();
      if (!name) {
        Message.error('备份失败：请确认本地服务在运行');
        return;
      }
      Message.success(`已生成备份 ${name}`);
      const items = await listBackups();
      setBackups(items);
    } finally {
      setBackingUp(false);
    }
  };

  const restoreBackup = (name: string) => {
    Modal.confirm({
      title: '恢复这份备份？',
      content: `当前数据会被「${name}」覆盖。建议先点「导出备份」留一份现在的数据。`,
      okText: '确认恢复',
      cancelText: '取消',
      okButtonProps: { status: 'danger' },
      onOk: async () => {
        // 恢复是覆盖性操作，先给当前数据留一份快照
        await createBackup();
        const snapshot = await fetchBackup(name);
        if (!snapshot?.dataByEnterprise) {
          Message.error('备份读取失败，文件可能已损坏或被删除');
          return;
        }
        restoreData(snapshot.dataByEnterprise, {
          enterpriseId: snapshot.enterpriseId,
          scope: snapshot.scope,
          enterprises: snapshot.enterprises,
        });
        Message.success(`已恢复到 ${name}`);
      },
    });
  };

  useEffect(() => {
    let cancelled = false;
    void listBackups().then((items) => {
      if (!cancelled) setBackups(items);
    });
    return () => {
      cancelled = true;
    };
  }, [savedAt]);

  const handleExport = () => {
    const text = exportStateText(state);
    downloadText(backupFileName('json'), text, 'application/json;charset=utf-8', false);
    Message.success('备份已导出，请存到你自己的目录');
  };

  const handleImport = async (file: File) => {
    try {
      const text = await file.text();
      const restored = importStateText(text);
      restoreData(restored.dataByEnterprise, {
        enterpriseId: restored.enterpriseId,
        scope: restored.scope,
        enterprises: restored.enterprises,
      });
      Message.success(
        `已恢复 ${Object.keys(restored.dataByEnterprise).length} 个账套的数据`
      );
    } catch (error) {
      Message.error(error instanceof Error ? error.message : '恢复失败：文件无法解析');
    }
  };

  return (
    <>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 24 }}>
          <div>
            <Title heading={5} style={{ margin: 0 }}>
              数据管理
            </Title>
            <Text type="secondary">数据会镜像到本机 SQLite 数据库，浏览器另有缓存；换电脑时用「导出备份」带走</Text>
            <div style={{ marginTop: 8 }}>
              <Text type="secondary" style={{ fontSize: 12 }}>
                当前账套：{enterprise.name} · {enterprise.period}
              </Text>
            </div>
          </div>
          <Space>
            <Button icon={<IconDownload />} onClick={handleExport}>
              导出备份
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json"
              style={{ display: 'none' }}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void handleImport(file);
                event.target.value = '';
              }}
            />
            <Button type="primary" icon={<IconUpload />} onClick={() => fileRef.current?.click()}>
              恢复备份
            </Button>
          </Space>
        </div>
      </Card>

      <Row gutter={16} style={{ marginTop: 16 }}>
        <ColItem span={6}>
          <Card>
            <Statistic title="账套数" value={summary.enterprises} suffix="个" />
          </Card>
        </ColItem>
        <ColItem span={6}>
          <Card>
            <Statistic title="发票" value={summary.invoices} suffix="张" />
          </Card>
        </ColItem>
        <ColItem span={6}>
          <Card>
            <Statistic title="记账凭证" value={summary.vouchers} suffix="张" />
          </Card>
        </ColItem>
        <ColItem span={6}>
          <Card>
            <Statistic
              title="最近保存"
              value={summary.savedAt ? new Date(summary.savedAt).toLocaleTimeString('zh-CN') : '—'}
            />
          </Card>
        </ColItem>
      </Row>

      {cacheStatus !== 'ok' && (
        <Alert
          style={{ marginTop: 16 }}
          type={cacheStatus === 'failed' ? 'error' : 'warning'}
          title={
            cacheStatus === 'failed'
              ? '浏览器缓存写入失败'
              : cacheStatus === 'metadata-only'
                ? '数据量超出浏览器缓存上限，只缓存了必要信息'
                : '数据量较大，浏览器缓存已省略操作日志'
          }
          content={
            '账套数据以本地数据库为准，浏览器缓存只是加速。当前数据量 ' +
            (cacheBytes / 1024 / 1024).toFixed(2) +
            ' MB，浏览器单站点上限约 5MB，超出后会自动降级。建议定期用「导出备份」另存一份。'
          }
        />
      )}

      <Card style={{ marginTop: 16 }} title="存档说明">
        <Descriptions
          column={1}
          data={[
            { label: '存储位置', value: storageMode === 'remote' ? '本地 SQLite（data/voucherledger.db）+ 浏览器缓存' : '仅浏览器 localStorage（本地服务未启动）' },
            { label: '存档位置状态', value: storageMode === 'remote' ? '已镜像到本地数据库' : '未连接本地服务，数据只在浏览器里' },
            { label: '自动保存', value: '任何新增凭证、导入发票、切换账套都会立即存档' },
            { label: '备份内容', value: '全部账套的发票与凭证、当前账套、当前工作空间' },
            {
              label: '数据体积',
              value: (cacheBytes / 1024 / 1024).toFixed(2) + ' MB（浏览器缓存上限约 5MB）',
            },
            { label: '导出格式', value: 'JSON（可再次导入恢复）' },
          ]}
        />
        <Alert
          style={{ marginTop: 16 }}
          type="warning"
          content="这里的数据是真实业务数据：不要提交到代码仓库，也不要上传到任何在线服务。换电脑时用「导出备份」带走。"
        />
        <div style={{ marginTop: 16 }}>
          <Button
            status="danger"
            icon={<IconRefresh />}
            onClick={() => {
              resetToSeed();
              Message.success('已清空本地存档并恢复到初始样例数据');
            }}
          >
            清空存档，恢复初始数据
          </Button>
        </div>
      </Card>

      <Card
        style={{ marginTop: 16 }}
        title="自动备份"
        extra={
          <Space>
            <Text type="secondary" style={{ fontSize: 12 }}>
              {storageMode === 'remote' ? '服务端每 5 分钟最多一份，保留最近 30 份' : '需要启动本地服务'}
            </Text>
            <Button size="small" icon={<IconHistory />} loading={backingUp} onClick={manualBackup} disabled={storageMode !== 'remote'}>
              {backingUp ? '备份中' : '立即备份'}
            </Button>
          </Space>
        }
      >
        {backups.length ? (
          <Table
            rowKey="name"
            size="small"
            pagination={false}
            data={backups.slice(0, 8)}
            columns={[
              {
                title: '备份内容',
                dataIndex: 'name',
                render: (name: string, item: BackupInfo) =>
                  item.broken ? (
                    <span>{name}（文件损坏）</span>
                  ) : (
                    <span>{name}</span>
                  ),
              },
              { title: '时间', dataIndex: 'createdAt', width: 190 },
              {
                title: '客户 / 凭证',
                width: 130,
                render: (_: unknown, item: BackupInfo) =>
                  item.broken ? '—' : `${item.enterprises ?? 0} 户 / ${item.vouchers ?? 0} 张`,
              },
              {
                title: '大小',
                dataIndex: 'bytes',
                width: 110,
                align: 'right' as const,
                render: (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`,
              },
              {
                title: '操作',
                width: 90,
                render: (_: unknown, item: BackupInfo) => (
                  <Button size="mini" onClick={() => restoreBackup(item.name)}>
                    恢复
                  </Button>
                ),
              },
            ]}
          />
        ) : (
          <Text type="secondary">还没有备份。启动本地服务并保存一次数据后，会自动生成快照。</Text>
        )}
      </Card>
    </>
  );
}
