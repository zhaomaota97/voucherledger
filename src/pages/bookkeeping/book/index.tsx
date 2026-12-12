import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Card,
  Empty,
  Input,
  Message,
  Select,
  Space,
  Table,
  Tag,
  Typography,
} from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { getToken } from '@/utils/auth';
import { useEnterprise } from '@/bookkeeping/enterprise';

const money = (v: number) =>
  (v || 0).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BookPage() {
  const { period } = useEnterprise();
  const [groups, setGroups] = useState<any[]>([]);
  const [index, setIndex] = useState(0);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [periodFilter, setPeriodFilter] = useState<string>('');
  const [jump, setJump] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .book(periodFilter || undefined)
      .then((res) => {
        setGroups(res.groups || []);
        setIndex(0);
      })
      .catch((e) => setError(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, [periodFilter]);

  const current = groups[index];

  const periods = useMemo(() => {
    const set = new Set<string>();
    groups.forEach((g) => set.add(String(g.date || '').slice(0, 7)));
    return Array.from(set).sort().reverse();
  }, [groups]);

  const go = (delta: number) =>
    setIndex((i) => Math.min(Math.max(i + delta, 0), Math.max(groups.length - 1, 0)));

  const onPickFile = async (files: FileList | null) => {
    if (!files || !files.length || !current) return;
    try {
      for (const f of Array.from(files)) {
        await enterpriseApi.uploadAttachment(current.id, f);
      }
      Message.success('影像已上传');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  const isImage = (url: string, name: string) =>
    /\.(png|jpe?g|webp|gif)$/i.test(name) || /image\//.test(url);

  const attachmentUrl = (a: any) => {
    // 附件访问需要 token，这里用 blob 方式打开不便；直接给带 token 的下载链接由浏览器携带不了 header，
    // 所以用 fetch 转 blob 后打开。
    return a.url;
  };

  const openAttachment = async (a: any) => {
    try {
      const res = await fetch(a.url, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error(`打开失败 ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      window.open(url, '_blank');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 20 }}>
      <style>{`@media print { .no-print { display: none !important; } .book-page { box-shadow: none !important; } }`}</style>
      <Typography.Title heading={5}>凭证册</Typography.Title>
      <Typography.Text type="secondary">
        一张记账凭证 + 它关联的发票 + 影像附件 = 一组。像翻账本一样逐组查看、打印。
      </Typography.Text>

      {error && <Alert type="error" content={error} style={{ marginTop: 12 }} />}

      <Card style={{ marginTop: 12 }} className="no-print">
        <Space wrap>
          <span>期间：</span>
          <Select
            value={periodFilter}
            onChange={setPeriodFilter}
            style={{ width: 150 }}
            placeholder="全部期间"
            allowClear
          >
            {periods.map((p) => (
              <Select.Option key={p} value={p}>
                {p}
              </Select.Option>
            ))}
          </Select>
          <Button onClick={() => setPeriodFilter(period?.key?.slice(0, 7) || '')}>
            当前期间
          </Button>
          <Button onClick={load} loading={loading}>
            刷新
          </Button>
          <span style={{ marginLeft: 12 }}>
            第 <b>{groups.length ? index + 1 : 0}</b> / {groups.length} 组
          </span>
          <Button onClick={() => go(-1)} disabled={index <= 0}>
            上一组
          </Button>
          <Button onClick={() => go(1)} disabled={index >= groups.length - 1}>
            下一组
          </Button>
          <Input
            style={{ width: 90 }}
            placeholder="跳转"
            value={jump}
            onChange={setJump}
            onPressEnter={() => {
              const n = Number(jump);
              if (n >= 1 && n <= groups.length) setIndex(n - 1);
            }}
          />
          <Button onClick={() => window.print()}>打印本组</Button>
        </Space>
      </Card>

      {!current && !loading && (
        <Card style={{ marginTop: 16 }}>
          <Empty description="这个期间还没有凭证" />
        </Card>
      )}

      {current && (
        <div
          className="book-page"
          style={{
            marginTop: 16,
            display: 'flex',
            gap: 16,
            alignItems: 'flex-start',
            flexWrap: 'wrap',
          }}
        >
          {/* 左页：凭证 */}
          <Card style={{ flex: '1 1 560px', minWidth: 420 }} title={`记账凭证 ${current.number}`}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
              <span>日期：{current.date}</span>
              <span>
                状态：<Tag color={current.status === 'posted' ? 'green' : 'orange'}>{current.status === 'posted' ? '已记账' : current.status}</Tag>
              </span>
            </div>
            <div style={{ marginBottom: 8, color: '#4e5969' }}>摘要：{current.summary}</div>
            <Table
              size="small"
              pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
              data={current.entries}
              rowKey={(r: any) => `${r.account_code}-${r.debit}-${r.credit}-${r.summary}`}
              columns={[
                { title: '摘要', dataIndex: 'summary' },
                { title: '科目', render: (_: any, r: any) => `${r.account_code} ${r.account_name}` },
                { title: '借方', dataIndex: 'debit', align: 'right', render: (v: number) => money(v) },
                { title: '贷方', dataIndex: 'credit', align: 'right', render: (v: number) => money(v) },
              ]}
            />
            <div style={{ marginTop: 8, textAlign: 'right' }}>
              合计：借 {money(current.debit)} / 贷 {money(current.credit)}
            </div>
            <div style={{ marginTop: 12 }} className="no-print">
              <Button
                onClick={async () => {
                  const name = window.prompt('模板名称', `模板-${current.number}`) || '';
                  if (!name) return;
                  try {
                    await enterpriseApi.saveAsTemplate(current.id, name);
                    Message.success('已保存为凭证模板，可在「口头记账」里选用');
                  } catch (e) {
                    Message.error(String((e as Error).message));
                  }
                }}
              >
                存为凭证模板
              </Button>
            </div>
          </Card>

          {/* 右页：发票 + 影像 */}
          <Card style={{ flex: '1 1 420px', minWidth: 360 }} title="发票与影像">            <div style={{ marginBottom: 8 }}>
              <b>发票（{current.invoices.length}）</b>
            </div>
            {current.invoices.length === 0 ? (
              <div style={{ color: '#86909c', marginBottom: 12 }}>无票业务（如工资、手续费）</div>
            ) : (
              <Table
                size="small"
                pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
                data={current.invoices}
                rowKey="id"
                columns={[
                  { title: '发票号', dataIndex: 'number' },
                  { title: '对方', dataIndex: 'counterparty' },
                  { title: '价税合计', dataIndex: 'total', align: 'right', render: (v: number) => money(v) },
                ]}
              />
            )}

            <div style={{ margin: '12px 0 8px' }}>
              <b>影像附件（{current.attachments.length}）</b>
            </div>
            <Space wrap>
              {current.attachments.map((a: any) => (
                <div key={a.id} style={{ border: '1px solid #e5e6eb', borderRadius: 6, padding: 6, width: 120 }}>
                  {isImage(attachmentUrl(a), a.filename) ? (
                    <img
                      src={attachmentUrl(a)}
                      alt={a.filename}
                      style={{ width: '100%', height: 80, objectFit: 'cover', cursor: 'pointer' }}
                      onClick={() => openAttachment(a)}
                    />
                  ) : (
                    <div
                      style={{ height: 80, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#86909c', cursor: 'pointer' }}
                      onClick={() => openAttachment(a)}
                    >
                      文件
                    </div>
                  )}
                  <div style={{ fontSize: 12, marginTop: 4, wordBreak: 'break-all' }}>{a.filename}</div>
                </div>
              ))}
              {current.attachments.length === 0 && (
                <span style={{ color: '#86909c' }}>暂无影像，可在右侧上传发票照片/PDF</span>
              )}
            </Space>
            <div style={{ marginTop: 12 }} className="no-print">
              <input
                ref={fileRef}
                type="file"
                accept=".jpg,.jpeg,.png,.webp,.pdf,.ofd"
                multiple
                style={{ display: 'none' }}
                onChange={(e) => onPickFile(e.target.files)}
              />
              <Space>
                <Button onClick={() => fileRef.current?.click()}>上传影像到本组</Button>
                <Button
                  onClick={async () => {
                    const input = document.createElement('input');
                    input.type = 'file';
                    input.multiple = true;
                    input.accept = '.jpg,.jpeg,.png,.webp,.pdf,.ofd';
                    input.onchange = async () => {
                      const files = Array.from(input.files || []);
                      if (!files.length) return;
                      try {
                        const res = await enterpriseApi.uploadAttachmentsBatch(files);
                        const matched = res.results.filter((r) => r.matched !== 'none' && r.matched !== 'skip');
                        Message.success(`导入 ${res.results.length} 个，自动挂接 ${matched.length} 个`);
                        res.results.forEach((r) => {
                          if (r.matched === 'none') Message.info(`${r.filename}：未匹配到凭证`);
                        });
                        load();
                      } catch (e) {
                        Message.error(String((e as Error).message));
                      }
                    };
                    input.click();
                  }}
                >
                  批量导入（按发票号/凭证号自动挂接）
                </Button>
              </Space>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
