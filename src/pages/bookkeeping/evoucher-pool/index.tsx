import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Button, Card, Input, Message, Popconfirm, Space, Statistic, Table, Tag, Typography } from '@arco-design/web-react';
import { IconDelete, IconDownload, IconEye, IconRefresh, IconSearch } from '@arco-design/web-react/icon';
import { enterpriseApi } from '@/utils/apiClient';
import { zipAttachments } from '@/bookkeeping/attachZip';

const { Title, Text } = Typography;

const ORIGINAL_EXT = ['.pdf', '.ofd', '.xml'];

function fileExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function formatSize(bytes?: number): string {
  const value = Number(bytes || 0);
  if (!value) return '-';
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / 1024 / 1024).toFixed(2)} MB`;
}

/** 电子凭证池：已上传的发票原件（PDF/OFD/XML）与凭证的挂接情况 */
export default function EvoucherPoolPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyword, setKeyword] = useState('');
  const [onlyOriginal, setOnlyOriginal] = useState(true);
  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState('');

  const downloadAll = async (items: any[]) => {
    if (!items.length) return;
    setZipping(true);
    try {
      const result = await zipAttachments(
        items.map((row) => ({ filename: row.filename, url: row.url })),
        `电子凭证-${items.length}个.zip`,
        (done, total) => setZipProgress(`${done}/${total}`)
      );
      Message.success(`已打包 ${result.packed} 个原件${result.failed ? `，${result.failed} 个失败` : ''}`);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setZipping(false);
      setZipProgress('');
    }
  };

  const load = () => {
    setLoading(true);
    enterpriseApi
      .attachments()
      .then((res: any) => setRows(res.items || []))
      .catch((e) => Message.error(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const filtered = useMemo(() => {
    const query = keyword.trim().toLowerCase();
    return rows.filter((row) => {
      if (onlyOriginal && !ORIGINAL_EXT.includes(fileExt(row.filename || ''))) return false;
      if (!query) return true;
      return [row.filename, row.voucher_number].some((field) =>
        String(field || '').toLowerCase().includes(query)
      );
    });
  }, [rows, keyword, onlyOriginal]);

  const linked = filtered.filter((row) => row.voucher_number).length;
  const unlinked = filtered.length - linked;

  const remove = async (row: any) => {
    try {
      await enterpriseApi.deleteAttachment(Number(row.id));
      Message.success('已删除');
      load();
    } catch (e) {
      Message.error(String((e as Error).message));
    }
  };

  return (
    <div style={{ padding: 12 }}>
      <Card>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <div>
            <Title id="tour-evoucher-head" heading={5} style={{ margin: 0 }}>
              电子凭证池
            </Title>
            <Text type="secondary" style={{ fontSize: 12 }}>
              存放上传的电子发票原件（PDF / OFD / XML），并显示其挂接的凭证。
            </Text>
          </div>
          <Space>
            <Input
              allowClear
              prefix={<IconSearch />}
              placeholder="搜索文件名或凭证字号"
              style={{ width: 240 }}
              value={keyword}
              onChange={setKeyword}
            />
            <Button loading={zipping} disabled={!filtered.length} onClick={() => downloadAll(filtered)}>
              {zipping ? `打包中 ${zipProgress}` : '打包下载'}
            </Button>
            <Button
              type={onlyOriginal ? 'primary' : 'secondary'}
              onClick={() => setOnlyOriginal((v) => !v)}
            >
              {onlyOriginal ? '只看发票原件' : '全部附件'}
            </Button>
            <Button icon={<IconRefresh />} onClick={load} loading={loading}>
              刷新
            </Button>
          </Space>
        </div>

        <Space size={32} style={{ marginBottom: 12 }}>
          <Statistic title="原件数" value={filtered.length} />
          <Statistic title="已关联凭证" value={linked} />
          <Statistic title="未关联" value={unlinked} />
        </Space>

        {unlinked > 0 && (
          <Alert
            style={{ marginBottom: 12 }}
            type="info"
            content="未关联的原件可以在「发票与归组」里挂到凭证，或直接在凭证附件里补传。"
          />
        )}

        <Table
          rowKey="id"
          size="small"
          loading={loading}
          data={filtered}
          pagination={{ pageSize: 50, showTotal: true, sizeCanChange: true }}
          columns={[
            { title: '文件名', dataIndex: 'filename', width: 280 },
            {
              title: '类型',
              width: 90,
              render: (_: any, row: any) => <Tag>{fileExt(row.filename || '').replace('.', '').toUpperCase() || '文件'}</Tag>,
            },
            { title: '大小', width: 100, align: 'right', render: (_: any, row: any) => formatSize(row.size_bytes) },
            {
              title: '上传时间',
              width: 170,
              render: (_: any, row: any) => String(row.created_at || '').slice(0, 19).replace('T', ' '),
            },
            {
              title: '关联凭证',
              width: 160,
              render: (_: any, row: any) =>
                row.voucher_number ? <Tag color="green">{row.voucher_number}</Tag> : <Tag>未关联</Tag>,
            },
            {
              title: '操作',
              width: 180,
              render: (_: any, row: any) => (
                <Space size={8}>
                  <a href={row.url} target="_blank" rel="noreferrer">
                    <IconEye /> 查看
                  </a>
                  <a href={row.url} download={row.filename}>
                    <IconDownload /> 下载
                  </a>
                  <Popconfirm title="删除这个原件？" onOk={() => remove(row)}>
                    <a style={{ color: '#f53f3f' }}>
                      <IconDelete /> 删除
                    </a>
                  </Popconfirm>
                </Space>
              ),
            },
          ] as any}
        />
      </Card>
    </div>
  );
}
