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
  const [zoom, setZoom] = useState<number | null>(null);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [rotate, setRotate] = useState(0);
  const stageRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [pdfPage, setPdfPage] = useState(1);
  const [pdfPages, setPdfPages] = useState(0);
  const [pdfScale, setPdfScale] = useState(1);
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

  // 切换附件/模式时重置缩放，重新按窗口适配
  useEffect(() => {
    setZoom(null);
    setNatural(null);
    setRotate(0);
    setPdfDoc(null);
    setPdfPage(1);
    setPdfPages(0);
  }, [activeId, mode, visible]);

  // PDF 用 pdf.js 自己渲染：不受浏览器内置阅读器影响，标题栏/翻页统一
  useEffect(() => {
    if (!visible || mode !== 'image' || !active || !isPdf(active)) return;
    const url = urls[Number(active.id)];
    if (!url) return;
    let cancelled = false;
    (async () => {
      try {
        const pdfjs: any = await import('pdfjs-dist');
        const worker: any = await import('pdfjs-dist/build/pdf.worker.min.js?url');
        (pdfjs as any).GlobalWorkerOptions.workerSrc = worker.default;
        const buf = await (await fetch(url)).arrayBuffer();
        const doc = await (pdfjs as any).getDocument({ data: buf }).promise;
        if (cancelled) return;
        setPdfDoc(doc);
        setPdfPages(doc.numPages || 0);
        setPdfPage(1);
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, mode, active, urls]);

  // 渲染当前页
  useEffect(() => {
    if (!pdfDoc || !canvasRef.current) return;
    let cancelled = false;
    (async () => {
      try {
        const page = await pdfDoc.getPage(pdfPage);
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const box = stageRef.current?.getBoundingClientRect();
        const fit = box ? Math.min((box.width - 32) / base.width, (box.height - 32) / base.height) : 1;
        const scale = Math.max(0.1, Math.min(zoom ?? fit, 6));
        setPdfScale(scale);
        const vp = page.getViewport({ scale });
        const canvas = canvasRef.current;
        if (!canvas) return;
        const dpr = window.devicePixelRatio || 1;
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        await page.render({ canvasContext: ctx, viewport: vp }).promise;
      } catch {
        /* ignore */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfDoc, pdfPage, zoom]);

  const idx = linked.findIndex((x) => Number(x.id) === Number(activeId));

  // 键盘：← → 切换，Esc 关闭，+/- 缩放
  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (mode !== 'image') return;
      if (e.key === 'ArrowLeft' && idx > 0) {
        e.preventDefault();
        setActiveId(Number(linked[idx - 1].id));
      } else if (e.key === 'ArrowRight' && idx >= 0 && idx < linked.length - 1) {
        e.preventDefault();
        setActiveId(Number(linked[idx + 1].id));
      } else if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault();
        setZoom((z) => Math.min(8, (z || 1) * 1.25));
      } else if (e.key === '-') {
        e.preventDefault();
        setZoom((z) => Math.max(0.1, (z || 1) / 1.25));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, mode, idx, linked, onClose]);

  /** 适应窗口：按图片原始尺寸和舞台大小算缩放比 */
  const fitZoom = (w: number, h: number) => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || !w || !h) return 1;
    const scale = Math.min((box.width - 32) / w, (box.height - 32) / h);
    // 小图（扫描件缩略图）放大到 3 倍就够看，再大只会更糊
    return Math.max(0.1, Math.min(scale, 3));
  };

  const baseZoom = zoom ?? (natural ? fitZoom(natural.w, natural.h) : 1);
  const shownZoom = active && isPdf(active) ? (zoom ?? pdfScale) : baseZoom;

  const body = (
    <>
      <style>{`
        .av-bar { display:flex; align-items:center; gap:8px; padding-bottom:8px; border-bottom:1px solid var(--color-border-2); }
        .av-body { display:flex; gap:8px; height:calc(100vh - 220px); min-height:420px; margin-top:8px; }
        .av-left { width:168px; border:1px solid var(--color-border-2); display:flex; flex-direction:column; border-radius:4px; overflow:hidden; }
        .av-left .hd { padding:5px 8px; border-bottom:1px solid var(--color-border-2); font-size:12px; color:var(--color-text-2); display:flex; align-items:center; justify-content:space-between; }
        .av-thumbs { flex:1; overflow:auto; padding:6px; }
        .av-thumb { position:relative; border:1px solid var(--color-border-2); border-radius:3px; margin-bottom:6px; cursor:pointer; overflow:hidden; background:var(--color-bg-2); }
        .av-thumb.active { border-color:#165dff; box-shadow:0 0 0 1px #165dff inset; }
        .av-thumb img { width:100%; height:84px; object-fit:contain; display:block; background:#f7f8fa; }
        .av-thumb .nm { font-size:11px; color:var(--color-text-2); padding:2px 4px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
        .av-thumb .cb { position:absolute; left:4px; top:4px; opacity:0; transition:opacity .15s; }
        .av-thumb:hover .cb, .av-thumb.active .cb { opacity:1; }
        .av-thumb .ord { position:absolute; right:4px; top:4px; background:rgba(0,0,0,.55); color:#fff; font-size:10px; line-height:14px; padding:0 4px; border-radius:2px; }
        .av-right { flex:1; border:1px solid var(--color-border-2); display:flex; flex-direction:column; border-radius:4px; overflow:hidden; min-width:0; }
        .av-right .hd { display:flex; align-items:center; gap:6px; padding:5px 8px; border-bottom:1px solid var(--color-border-2); }
        .av-name { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; font-size:12px; color:var(--color-text-2); }
        .av-tools { display:flex; align-items:center; gap:2px; }
        .av-tools .pct { min-width:46px; text-align:center; font-size:12px; color:var(--color-text-3); }
        .av-stage { flex:1; overflow:auto; background:#3b3f45; display:flex; align-items:center; justify-content:center; position:relative; }
        .av-stage img { display:block; background:#fff; transition:transform .08s ease-out; }
        .av-stage iframe { width:100%; height:100%; border:0; background:#fff; }
        .av-ft { padding:3px 8px; border-top:1px solid var(--color-border-2); color:var(--color-text-3); font-size:12px; display:flex; justify-content:space-between; }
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
        <Button size="small" disabled={!selected.length && !active} onClick={unlink}>
          取消关联
        </Button>
        {!asPage && (
          <Button size="small" onClick={onClose}>
            关闭
          </Button>
        )}
        <span style={{ marginLeft: 'auto', color: '#86909c', fontSize: 12 }}>
          {typeof attachCount === 'number' && attachCount > linked.length
            ? `共 ${linked.length} 个附件（另有 ${attachCount - linked.length} 张纸质单据）`
            : `共 ${linked.length} 个附件`}
        </span>
      </div>

      <div className="av-body">
        <div className="av-left">
          <div className="hd">
            <span>附件 {linked.length}</span>
            <Checkbox
              checked={selected.length === linked.length && linked.length > 0}
              indeterminate={selected.length > 0 && selected.length < linked.length}
              onChange={(c) => setSelected(c ? linked.map((x) => Number(x.id)) : [])}
            />
          </div>
          <div className="av-thumbs">
            {linked.length === 0 && <div className="av-empty">本凭证暂无附件</div>}
            {linked.map((a, i) => (
              <div
                key={a.id}
                className={`av-thumb${Number(a.id) === Number(activeId) ? ' active' : ''}`}
                onClick={() => setActiveId(Number(a.id))}
                title={a.filename}
              >
                <span className="ord">{i + 1}</span>
                <span className="cb">
                  <Checkbox
                    checked={selected.includes(Number(a.id))}
                    onChange={(c) =>
                      setSelected((cur) =>
                        c ? Array.from(new Set([...cur, Number(a.id)])) : cur.filter((x) => x !== Number(a.id))
                      )
                    }
                    onClick={(e) => e.stopPropagation()}
                  />
                </span>
                {isImage(a) && urls[Number(a.id)] ? (
                  <img src={urls[Number(a.id)]} alt={a.filename} />
                ) : (
                  <div style={{ height: 84, background: '#f7f8fa', lineHeight: '84px', textAlign: 'center', color: '#86909c', fontSize: 12 }}>
                    {isPdf(a) ? 'PDF' : '文件'}
                  </div>
                )}
                <div className="nm">{a.filename}</div>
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
            <span className="av-name" title={active ? active.filename : ''}>
              {active ? active.filename : '未选择附件'}
            </span>
            {mode === 'image' && active && isPdf(active) && pdfPages > 1 && (
              <span className="av-tools">
                <Button size="mini" disabled={pdfPage <= 1} onClick={() => setPdfPage((p) => Math.max(1, p - 1))}>
                  ‹
                </Button>
                <span className="pct">{pdfPage} / {pdfPages}</span>
                <Button size="mini" disabled={pdfPage >= pdfPages} onClick={() => setPdfPage((p) => Math.min(pdfPages, p + 1))}>
                  ›
                </Button>
              </span>
            )}
            {mode === 'image' && active && (isImage(active) || isPdf(active)) && (
              <span className="av-tools">
                <Button size="mini" onClick={() => setZoom((z) => Math.max(0.1, (z ?? shownZoom) / 1.25))}>−</Button>
                <span className="pct">{Math.round(shownZoom * 100)}%</span>
                <Button size="mini" onClick={() => setZoom((z) => Math.min(8, (z ?? shownZoom) * 1.25))}>＋</Button>
                <Button
                  size="mini"
                  onClick={() => {
                    if (isPdf(active)) {
                      setZoom(null);
                    } else if (natural) {
                      setZoom(fitZoom(natural.w, natural.h));
                    }
                  }}
                >
                  适应
                </Button>
                <Button size="mini" onClick={() => setZoom(1)}>
                  1:1
                </Button>
                {isImage(active) && (
                  <Button size="mini" onClick={() => setRotate((r) => (r + 90) % 360)}>
                    旋转
                  </Button>
                )}
              </span>
            )}
            {active && (
              <a href={urls[Number(active.id)] || active.url} target="_blank" rel="noreferrer" style={{ fontSize: 12 }}>
                下载
              </a>
            )}
          </div>
          <div className="av-stage" ref={stageRef}>
            {!active && <div style={{ color: '#c9cdd4' }}>选择左侧附件预览</div>}
            {active && mode === 'image' && urls[Number(active.id)] && (
              isImage(active) ? (
                <img
                  src={urls[Number(active.id)]}
                  alt={active.filename}
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    const nat = { w: img.naturalWidth || 1, h: img.naturalHeight || 1 };
                    setNatural(nat);
                    setZoom((z) => (z == null ? fitZoom(nat.w, nat.h) : z));
                  }}
                  style={{
                    width: natural ? Math.max(1, Math.round(natural.w * shownZoom)) : undefined,
                    height: natural ? Math.max(1, Math.round(natural.h * shownZoom)) : undefined,
                    transform: `rotate(${rotate}deg)`,
                    maxWidth: 'none',
                    maxHeight: 'none',
                    cursor: shownZoom > 1 ? 'grab' : 'default',
                  }}
                />
              ) : isPdf(active) ? (
                <canvas ref={canvasRef} style={{ background: '#fff', display: 'block', maxWidth: 'none', maxHeight: 'none' }} />
              ) : (
                <div style={{ color: '#c9cdd4', textAlign: 'center' }}>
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
          <div className="av-ft">
            <span>{linked.length ? `第 ${idx + 1} / ${linked.length} 张` : '0 / 0'}</span>
            <span>{linked.length ? '← → 切换 · +/- 缩放 · Esc 关闭' : ''}</span>
          </div>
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
        {/* 独立页签里页签标题已含凭证号，这里不再重复标题，给预览腾高度 */}
        <div style={{ padding: '10px 12px' }}>{body}</div>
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
