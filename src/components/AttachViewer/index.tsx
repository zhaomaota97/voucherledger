import React, { useEffect, useMemo, useState } from 'react';
import { Button, Checkbox, Message, Modal, Radio } from '@arco-design/web-react';
import { enterpriseApi } from '@/utils/apiClient';
import { getToken } from '@/utils/auth';

function isImage(a: any) {
  return /\.(jpg|jpeg|png|webp|gif|bmp)$/i.test(a.filename || '') || String(a.content_type || '').startsWith('image/');
}
function isPdf(a: any) {
  return /\.pdf$/i.test(a.filename || '') || String(a.content_type || '').includes('pdf');
}

function guessMime(name: string): string {
  const ext = (name || '').toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] || '';
  const map: Record<string, string> = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
    pdf: 'application/pdf',
    ofd: 'application/ofd',
    xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  };
  return map[ext] || 'application/octet-stream';
}

async function toBlobUrl(url: string, fileName = '') {
  const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!res.ok) throw new Error(`读取失败 ${res.status}`);
  const raw = await res.blob();
  // 服务端历史附件多为 octet-stream，必须按文件名重建 Blob，
  // 否则 <img> 不显示、<iframe> 会把 PDF 当附件下载。
  const mime = guessMime(fileName);
  const blob = raw.type && raw.type !== 'application/octet-stream' ? raw : new Blob([raw], { type: mime });
  return URL.createObjectURL(blob);
}

/**
 * 凭证附件查看器：逆向自金蝶「上传预览」弹窗
 * 左侧：全选 + 附件缩略图列表
 * 右侧：文档预览（图像/列表切换、翻页、缩放）
 * 顶部：上传附件 / 选择已有票据 / 取消关联 / 关闭
 */
export default function AttachViewer({
  visible,
  voucherId,
  voucherNumber,
  attachCount,
  asPage = false,
  onClose,
  onChanged,
}: {
  visible: boolean;
  voucherId?: number | string | null;
  voucherNumber?: string;
  attachCount?: number;
  /** 作为独立页面渲染（不套 Modal） */
  asPage?: boolean;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [linked, setLinked] = useState<any[]>([]);
  const [all, setAll] = useState<any[]>([]);
  const [selected, setSelected] = useState<number[]>([]);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [urls, setUrls] = useState<Record<number, string>>({});
  const [mode, setMode] = useState<'image' | 'list'>('image');
  const [busy, setBusy] = useState(false);
  const [pickOpen, setPickOpen] = useState(false);
  const fileRef = React.useRef<HTMLInputElement>(null);

  const load = async () => {
    setBusy(true);
    try {
      const res: any = await enterpriseApi.attachments();
      const items = (res?.items || []) as any[];
      // 账套里凭证 id 是数字，但前端凭证 id 就是「凭证字号」，所以两边都匹配
      const same = (x: any) =>
        (voucherNumber && x.voucher_number === voucherNumber) ||
        (voucherId != null && String(x.voucher_id) === String(voucherId));
      const mine = items.filter(same);
      setLinked(mine);
      setAll(items.filter((x) => !same(x)));
      if (mine.length && !mine.some((x) => Number(x.id) === Number(activeId))) {
        setActiveId(Number(mine[0].id));
      }
      if (!mine.length) setActiveId(null);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (visible) {
      setSelected([]);
      load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, voucherId, voucherNumber]);

  const active = useMemo(() => linked.find((x) => Number(x.id) === Number(activeId)), [linked, activeId]);

  // 加载当前预览的 blob（图片/PDF 需要带 token）
  useEffect(() => {
    if (!active) return;
    const id = Number(active.id);
    if (urls[id]) return;
    let revoked = '';
    toBlobUrl(active.url, active.filename)
      .then((u) => {
        revoked = u;
        setUrls((cur) => ({ ...cur, [id]: u }));
      })
      .catch(() => undefined);
    return () => {
      if (revoked) URL.revokeObjectURL(revoked);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);

  const voucherRef = voucherNumber || (voucherId != null ? String(voucherId) : '');
  const upload = async (files: File[]) => {
    if (!voucherRef || !files.length) {
      Message.warning('请先保存凭证');
      return;
    }
    try {
      setBusy(true);
      await enterpriseApi.uploadAttachmentsBatch(files, voucherRef);
      Message.success('已上传');
      await load();
      onChanged?.();
    } catch (e: any) {
      Message.error(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  const unlink = async () => {
    const ids = selected.length ? selected : active ? [Number(active.id)] : [];
    if (!ids.length) {
      Message.info('请先选择附件');
      return;
    }
    try {
      setBusy(true);
      for (const id of ids) await enterpriseApi.linkAttachment(id, null);
      Message.success('已取消关联');
      setSelected([]);
      await load();
      onChanged?.();
    } catch (e: any) {
      Message.error(String(e.message || e));
    } finally {
      setBusy(false);
    }
  };

  const linkExisting = async (id: number) => {
    try {
      await enterpriseApi.linkAttachment(id, voucherRef || null);
      Message.success('已关联到本凭证');
      await load();
      onChanged?.();
    } catch (e: any) {
      Message.error(String(e.message || e));
    }
  };

  // 预加载所有图片附件，左侧每张都能显示缩略图
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      for (const a of linked) {
        if (!isImage(a)) continue;
        const id = Number(a.id);
        if (urls[id]) continue;
        try {
          const u = await toBlobUrl(a.url, a.filename);
          if (cancelled) {
            URL.revokeObjectURL(u);
            return;
          }
          setUrls((cur) => (cur[id] ? cur : { ...cur, [id]: u }));
        } catch {
          /* ignore */
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, linked]);

  const idx = linked.findIndex((x) => Number(x.id) === Number(activeId));

  const body = (
    <>
      <style>{`
        .av-bar { display:flex; align-items:center; gap:8px; padding-bottom:8px; border-bottom:1px solid var(--color-border-2); }
        .av-body { display:flex; gap:8px; height:560px; margin-top:8px; }
        .av-left { width:220px; border:1px solid var(--color-border-2); display:flex; flex-direction:column; }
        .av-left .hd { padding:6px 8px; border-bottom:1px solid var(--color-border-2); font-size:12px; color:var(--color-text-2); }
        .av-thumbs { flex:1; overflow:auto; padding:8px; }
        .av-thumb { border:1px solid var(--color-border-2); border-radius:2px; margin-bottom:8px; padding:4px; cursor:pointer; font-size:12px; }
        .av-thumb.active { border-color:#165dff; box-shadow:0 0 0 1px #165dff inset; }
        .av-thumb img { width:100%; height:120px; object-fit:contain; background:var(--color-fill-2); display:block; }
        .av-right { flex:1; border:1px solid var(--color-border-2); display:flex; flex-direction:column; }
        .av-right .hd { display:flex; align-items:center; gap:8px; padding:6px 8px; border-bottom:1px solid var(--color-border-2); }
        .av-stage { flex:1; overflow:auto; background:#525659; display:flex; align-items:center; justify-content:center; }
        .av-stage img { max-width:100%; max-height:100%; background:var(--color-bg-2); }
        .av-stage iframe { width:100%; height:100%; border:0; background:var(--color-bg-2); }
        .av-ft { padding:4px 8px; border-top:1px solid #e5e6eb; color:var(--color-text-3); font-size:12px; text-align:center; }
        .av-empty { color:var(--color-text-3); padding:40px 0; text-align:center; }
      `}</style>

      <div className="av-bar">
        <input
          ref={fileRef}
          type="file"
          multiple
          style={{ display: 'none' }}
          onChange={(e) => {
            const files = Array.from(e.target.files || []);
            e.target.value = '';
            upload(files);
          }}
        />
        <Button type="primary" size="small" onClick={() => fileRef.current?.click()} loading={busy}>
          上传附件
        </Button>
        <Button size="small" onClick={() => setPickOpen(true)}>
          选择已有票据
        </Button>
        <Button size="small" onClick={unlink}>
          取消关联
        </Button>
        <Button size="small" onClick={onClose}>
          关闭
        </Button>
        <span style={{ marginLeft: 'auto', color: '#86909c', fontSize: 12 }}>
          共 {linked.length} 个附件
          {typeof attachCount === 'number' && attachCount !== linked.length && (
            <span
              style={{ marginLeft: 6, color: '#ff7d00' }}
              title="附单据是金蝶凭证上手工填写的张数（含纸质单据），不等于上传的影像数量；金蝶对该凭证同样只显示 1 个影像"
            >
              （附单据 {attachCount} 张，其中 {Math.max(attachCount - linked.length, 0)} 张为纸质/未上传影像）
            </span>
          )}
        </span>
      </div>

      <div className="av-body">
        <div className="av-left">
          <div className="hd">
            <Checkbox
              checked={selected.length === linked.length && linked.length > 0}
              indeterminate={selected.length > 0 && selected.length < linked.length}
              onChange={(c) => setSelected(c ? linked.map((x) => Number(x.id)) : [])}
            >
              全选
            </Checkbox>
          </div>
          <div className="av-thumbs">
            {linked.length === 0 && <div className="av-empty">本凭证暂无附件</div>}
            {linked.map((a) => (
              <div
                key={a.id}
                className={`av-thumb${Number(a.id) === Number(activeId) ? ' active' : ''}`}
                onClick={() => setActiveId(Number(a.id))}
              >
                <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
                  <Checkbox
                    checked={selected.includes(Number(a.id))}
                    onChange={(c) =>
                      setSelected((cur) =>
                        c ? Array.from(new Set([...cur, Number(a.id)])) : cur.filter((x) => x !== Number(a.id))
                      )
                    }
                    onClick={(e) => e.stopPropagation()}
                  />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {a.filename}
                  </span>
                </div>
                {isImage(a) && urls[Number(a.id)] ? (
                  <img src={urls[Number(a.id)]} alt={a.filename} />
                ) : (
                  <div style={{ height: 60, background: '#f7f8fa', lineHeight: '60px', textAlign: 'center', color: '#86909c' }}>
                    {isPdf(a) ? 'PDF' : '文件'}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>

        <div className="av-right">
          <div className="hd">
            <Radio.Group type="button" size="mini" value={mode} onChange={(v) => setMode(v as any)}>
              <Radio value="image">图像</Radio>
              <Radio value="list">列表</Radio>
            </Radio.Group>
            <span style={{ marginLeft: 'auto', color: '#86909c', fontSize: 12 }}>
              {active ? active.filename : '未选择附件'}
            </span>
            {active && (
              <a href={urls[Number(active.id)] || active.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                下载
              </a>
            )}
          </div>
          <div className="av-stage">
            {!active && <div style={{ color: '#c9cdd4' }}>选择左侧附件预览</div>}
            {active && mode === 'image' && urls[Number(active.id)] && (
              isImage(active) ? (
                <img src={urls[Number(active.id)]} alt={active.filename} />
              ) : isPdf(active) ? (
                <iframe src={urls[Number(active.id)]} title={active.filename} />
              ) : (
                <div style={{ color: 'var(--color-bg-2)', textAlign: 'center' }}>
                  该类型不支持预览，请点右上角「下载」查看
                </div>
              )
            )}
            {active && mode === 'list' && (
              <div style={{ background: 'var(--color-bg-2)', width: '100%', height: '100%', padding: 12, overflow: 'auto' }}>
                {linked.map((a) => (
                  <div key={a.id} style={{ display: 'flex', gap: 10, padding: '6px 0', borderBottom: '1px solid #f2f3f5' }}>
                    <a href={urls[Number(a.id)] || a.url} target="_blank" rel="noreferrer" style={{ flex: 1 }}>
                      {a.filename}
                    </a>
                    <span style={{ color: '#86909c', fontSize: 12 }}>{String(a.created_at || '').slice(0, 19).replace('T', ' ')}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="av-ft">{linked.length ? `${idx + 1} / ${linked.length}` : '0 / 0'}</div>
        </div>
      </div>

      <Modal
        visible={pickOpen}
        title="选择已有票据"
        footer={null}
        onCancel={() => setPickOpen(false)}
        style={{ width: 720 }}
        unmountOnExit
      >
        <div style={{ maxHeight: 420, overflow: 'auto' }}>
          {all.length === 0 && <div className="av-empty">没有可关联的附件</div>}
          {all.map((a) => (
            <div key={a.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '6px 0', borderBottom: '1px solid #f7f8fa' }}>
              <span style={{ flex: 1 }}>{a.filename}</span>
              <span style={{ color: '#86909c', fontSize: 12 }}>{String(a.created_at || '').slice(0, 10)}</span>
              <Button size="mini" type="primary" onClick={() => linkExisting(Number(a.id))}>
                关联
              </Button>
            </div>
          ))}
        </div>
      </Modal>
    </>
  );

  if (asPage) {
    return (
      <div style={{ background: 'var(--color-bg-2)', border: '1px solid #e5e6eb', minHeight: 640 }}>
        <div style={{ padding: '8px 12px', borderBottom: '1px solid #e5e6eb', fontWeight: 600 }}>
          附件预览{voucherNumber ? ` · ${voucherNumber}` : ''}
        </div>
        <div style={{ padding: 12 }}>{body}</div>
      </div>
    );
  }

  return (
    <Modal
      visible={visible}
      title={`上传预览${voucherNumber ? ` · ${voucherNumber}` : ''}`}
      footer={null}
      onCancel={onClose}
      style={{ width: 1200, top: 24 }}
      unmountOnExit
    >
      {body}
    </Modal>
  );
}
