import React, { useEffect, useMemo, useState } from 'react';
import { Button, Input, Message, Pagination } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { getToken } from '@/utils/auth';
import { zipAttachments } from '@/bookkeeping/attachZip';

/**
 * 附件管理：照金蝶「设置 → 附件管理」重做
 * 顶部：附件名称 + 选择文件 + 上传 / 重置
 * 列表：名称 | 上传人 | 上传时间 | 操作（查看 / 删除）
 * 底部：当前共 N 记录 + 分页
 */
export default function AttachmentsPage() {
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [name, setName] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [zipping, setZipping] = useState(false);
  const [zipProgress, setZipProgress] = useState('');

  const downloadAll = async () => {
    if (!rows.length) return;
    setZipping(true);
    setZipProgress('');
    try {
      const result = await zipAttachments(
        rows.map((row) => ({ filename: row.filename, url: row.url })),
        `附件-${rows.length}个.zip`,
        (done, total) => setZipProgress(`${done}/${total}`)
      );
      Message.success(`已打包 ${result.packed} 个文件${result.failed ? `，${result.failed} 个失败` : ''}`);
    } catch (e) {
      Message.error(String((e as Error).message));
    } finally {
      setZipping(false);
      setZipProgress('');
    }
  };
  const fileRef = React.useRef<HTMLInputElement>(null);

  const load = () => {
    setLoading(true);
    enterpriseApi
      .attachments()
      .then((res) => {
        setRows(res.items || []);
        setPage(1);
      })
      .catch((e) => Message.error(String(e.message || e)))
      .finally(() => setLoading(false));
  };

  useEffect(load, []);

  const paged = useMemo(() => rows.slice((page - 1) * pageSize, page * pageSize), [rows, page, pageSize]);

  const upload = async () => {
    if (!file) {
      Message.warning('请选择文件');
      return;
    }
    try {
      setLoading(true);
      const res: any = await enterpriseApi.uploadAttachmentsBatch([file]);
      if (res?.results?.[0]?.matched === 'skip') {
        Message.error(res.results[0].reason || '上传失败');
      } else {
        Message.success('上传成功');
        setName('');
        setFile(null);
        if (fileRef.current) fileRef.current.value = '';
        load();
      }
    } catch (e: any) {
      Message.error(String(e.message || e));
    } finally {
      setLoading(false);
    }
  };

  const open = async (row: any) => {
    try {
      const res = await fetch(row.url, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error(`打开失败 ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const w = window.open(url, '_blank');
      if (!w) {
        const a = document.createElement('a');
        a.href = url;
        a.download = row.filename;
        a.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (e: any) {
      Message.error(String(e.message || e));
    }
  };

  const remove = async (row: any) => {
    try {
      await enterpriseApi.deleteAttachment(Number(row.id));
      Message.success('已删除');
      load();
    } catch (e: any) {
      Message.error(String(e.message || e));
    }
  };

  return (
    <div style={{ padding: 12, background: 'var(--color-fill-2)', minHeight: 'calc(100vh - 60px)' }}>
      <style>{`
        .at-wrap { background: var(--color-bg-2); border: 1px solid var(--color-border-2); padding: 12px; }
        .at-form { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 10px; }
        .at-form .lbl { width: 70px; font-size: 13px; color: var(--color-text-2); }
        .at-table { width: 100%; border-collapse: collapse; font-size: 13px; }
        .at-table th, .at-table td { border: 1px solid var(--color-border-2); padding: 6px 8px; height: 32px; }
        .at-table thead th { background: var(--color-fill-1); font-weight: 600; text-align: left; }
        .at-table td.center { text-align: center; }
        .at-bar { display: flex; justify-content: space-between; align-items: center; padding: 6px 2px; color: var(--color-text-3); font-size: 12px; }
      `}</style>

      <div className="at-wrap">
        <div className="at-form">
          <span className="lbl">附件名称：</span>
          <Input
            value={name}
            onChange={setName}
            placeholder="不填则用文件名"
            style={{ width: 260 }}
          />
          <span className="lbl">附件：</span>
          <input
            ref={fileRef}
            type="file"
            onChange={(e) => setFile(e.target.files?.[0] || null)}
            style={{ fontSize: 12 }}
          />
          <span style={{ color: 'var(--color-text-3)', fontSize: 12 }}>
            支持 xls/xlsx/doc/docx/pdf/jpg/png 等格式，大小不超过 20MB
          </span>
          <Button type="primary" size="small" onClick={upload} loading={loading}>
            上传
          </Button>
          <Button
            size="small"
            onClick={() => {
              setName('');
              setFile(null);
              if (fileRef.current) fileRef.current.value = '';
            }}
          >
            重置
          </Button>
        </div>

        <div className="at-bar">
          <span>附件列表</span>
          <span>
            当前共 {rows.length} 记录
            <Button
              size="mini"
              style={{ marginLeft: 12 }}
              loading={zipping}
              disabled={!rows.length}
              onClick={downloadAll}
            >
              {zipping ? `打包中 ${zipProgress}` : '打包下载全部'}
            </Button>
          </span>
        </div>

        <table className="at-table">
          <thead>
            <tr>
              <th style={{ width: '40%' }}>名称</th>
              <th style={{ width: 120 }}>上传人</th>
              <th style={{ width: 180 }}>上传时间</th>
              <th style={{ width: 160 }}>关联凭证</th>
              <th style={{ width: 140 }}>操作</th>
            </tr>
          </thead>
          <tbody>
            {paged.length === 0 && (
              <tr>
                <td colSpan={5} style={{ textAlign: 'center', color: 'var(--color-text-3)', padding: 20 }}>
                  暂无附件
                </td>
              </tr>
            )}
            {paged.map((row) => (
              <tr key={row.id}>
                <td>
                  <a onClick={() => open(row)} style={{ color: '#165dff' }}>
                    {row.filename}
                  </a>
                </td>
                <td className="center">{row.uploader || 'LF'}</td>
                <td className="center">{String(row.created_at || '').slice(0, 19).replace('T', ' ')}</td>
                <td className="center">{row.voucher_number || ''}</td>
                <td className="center">
                  <Button size="mini" type="primary" onClick={() => open(row)} style={{ marginRight: 6 }}>
                    查看
                  </Button>
                  <Button size="mini" status="danger" onClick={() => remove(row)}>
                    删除
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="at-bar">
          <span />
          <Pagination
            size="small"
            current={page}
            pageSize={pageSize}
            total={rows.length}
            showTotal
            onChange={(p) => setPage(p)}
            onPageSizeChange={(s) => {
              setPageSize(s);
              setPage(1);
            }}
            sizeCanChange
          />
        </div>
      </div>
    </div>
  );
}
