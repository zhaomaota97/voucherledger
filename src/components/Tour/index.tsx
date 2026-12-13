import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@arco-design/web-react';

export interface TourStep {
  /** CSS 选择器，找不到就居中显示 */
  selector?: string;
  /** 多选择器：从左到右找第一个存在的（用于不同页面结构不同的锚点） */
  selectors?: string[];
  /** 讲这一步之前先跳到哪个页面，如 /bookkeeping/templates */
  path?: string;
  title: string;
  desc: string;
  /** 圈选区域的额外留白 */
  padding?: number;
}

interface TourProps {
  steps: TourStep[];
  visible: boolean;
  onClose: () => void;
  /** 步骤带 path 时用于跳页 */
  onNavigate?: (path: string) => void;
}

const TOOLTIP_W = 340;

const Tour: React.FC<TourProps> = ({ steps, visible, onClose, onNavigate }) => {
  const [index, setIndex] = useState(0);
  const [rectState, setRect] = useState<DOMRect | null>(null);
  // 记录当前 rect 属于哪一步，避免切步时先按上一步的位置画一帧
  const [rectIndex, setRectIndex] = useState(-1);
  const timer = useRef<number>(0);

  const pick = useCallback((step: TourStep): HTMLElement | null => {
    const sels = step.selectors?.length ? step.selectors : step.selector ? [step.selector] : [];
    for (const sel of sels) {
      const nodes = Array.from(document.querySelectorAll(sel)) as HTMLElement[];
      // 多个页签并存（keep-alive），只认可见的那个
      const node = nodes.find((n) => {
        const r = n.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      });
      if (node) return node;
    }
    return null;
  }, []);

  const measure = useCallback(
    (attempt = 0) => {
      const step = steps[index];
      if (!step) {
        setRect(null);
        setRectIndex(index);
        return;
      }
      // 没有锚点的步骤直接居中显示说明，别空转轮询
      const hasAnchor = step.selectors?.length || step.selector;
      if (!hasAnchor) {
        setRect(null);
        setRectIndex(index);
        return;
      }
      const el = pick(step);
      if (!el) {
        // 刚跳页时目标还没渲染出来，短轮询等它出现
        if (attempt < 30) {
          timer.current = window.setTimeout(() => measure(attempt + 1), 80);
        } else {
          setRect(null);
          setRectIndex(index);
        }
        return;
      }
      const box = el.getBoundingClientRect();
      const visible =
        box.top >= 0 && box.left >= 0 && box.bottom <= window.innerHeight && box.right <= window.innerWidth;
      // 比视口还高的目标（工作区/长列表）不要滚动，否则会把页面滚到莫名其妙的位置
      const tallerThanViewport = box.height > window.innerHeight * 0.9;
      if (!visible && !tallerThanViewport) {
        el.scrollIntoView({ block: 'center', inline: 'center' });
      }
      // 等布局稳定再落位置：跳页后的第一两帧目标尺寸还会变
      const commit = (tries = 0) => {
        const r1 = el.getBoundingClientRect();
        requestAnimationFrame(() => {
          const r2 = el.getBoundingClientRect();
          const moved =
            Math.abs(r1.top - r2.top) > 2 ||
            Math.abs(r1.left - r2.left) > 2 ||
            Math.abs(r1.height - r2.height) > 2 ||
            Math.abs(r1.width - r2.width) > 2;
          if (moved && tries < 4) {
            commit(tries + 1);
            return;
          }
          setRect(r2);
          setRectIndex(index);
        });
      };
      commit();
    },
    [index, steps, pick],
  );
  );

  useEffect(() => {
    if (!visible) return;
    setIndex(0);
  }, [visible]);

  useLayoutEffect(() => {
    if (!visible) return;
    const step = steps[index];
    if (step?.path && onNavigate) onNavigate(step.path);
    measure();
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      window.clearTimeout(timer.current);
    };
  }, [visible, measure, index, steps, onNavigate]);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => Math.min(i + 1, steps.length - 1));
      if (e.key === 'ArrowLeft') setIndex((i) => Math.max(i - 1, 0));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose, steps.length]);

  if (!visible || !steps.length) return null;

  const step = steps[index];
  // 当前步还没量完就别用上一步的 rect 画，否则会先闪一下旧位置
  const rect = rectIndex === index ? rectState : null;

  // 新一步还没测量出来：只显示遮罩，别先画在旧位置再跳
  if (rectIndex !== index) {
    return (
      <div style={{ position: 'fixed', inset: 0, zIndex: 2000, pointerEvents: 'none' }}>
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)' }} />
      </div>
    );
  }
  const pad = step.padding ?? 6;
  const last = index === steps.length - 1;

  const vh = typeof window === 'undefined' ? 800 : window.innerHeight;
  const vw = typeof window === 'undefined' ? 1200 : window.innerWidth;
  const TIP_H = 200;
  const gap = pad + 12;

  const placeTip = (): React.CSSProperties => {
    if (!rect) {
      return {
        position: 'fixed',
        top: '38%',
        left: `calc(50% - ${TOOLTIP_W / 2}px)`,
        width: TOOLTIP_W,
      };
    }
    const clampTop = (v: number) => Math.min(Math.max(v, 16), vh - TIP_H - 16);
    const clampLeft = (v: number) => Math.min(Math.max(v, 16), vw - TOOLTIP_W - 16);
    const fitsBelow = rect.bottom + gap + TIP_H <= vh;
    const fitsAbove = rect.top - gap - TIP_H >= 0;
    const fitsRight = rect.right + gap + TOOLTIP_W <= vw;
    const fitsLeft = rect.left - gap - TOOLTIP_W >= 0;
    const tall = rect.height > vh * 0.45;

    // 目标比视口还高（侧边栏 / 工作区）：提示框放目标旁边，别压目标底部
    if (tall) {
      if (fitsRight) {
        return { position: 'fixed', top: clampTop(rect.top + 16), left: rect.right + gap, width: TOOLTIP_W };
      }
      if (fitsLeft) {
        return { position: 'fixed', top: clampTop(rect.top + 16), left: rect.left - gap - TOOLTIP_W, width: TOOLTIP_W };
      }
      return { position: 'fixed', top: 16, left: clampLeft(rect.left + 16), width: TOOLTIP_W };
    }
    if (fitsBelow) {
      return { position: 'fixed', top: rect.bottom + gap, left: clampLeft(rect.left), width: TOOLTIP_W };
    }
    if (fitsAbove) {
      return { position: 'fixed', top: rect.top - gap - TIP_H, left: clampLeft(rect.left), width: TOOLTIP_W };
    }
    if (fitsRight) {
      return { position: 'fixed', top: clampTop(rect.top), left: rect.right + gap, width: TOOLTIP_W };
    }
    if (fitsLeft) {
      return { position: 'fixed', top: clampTop(rect.top), left: rect.left - gap - TOOLTIP_W, width: TOOLTIP_W };
    }
    return { position: 'fixed', top: clampTop(rect.top), left: clampLeft(rect.left), width: TOOLTIP_W };
  };

  const tipStyle = placeTip();

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2000, pointerEvents: 'none' }}>
      {/* 遮罩 + 高亮 */}
      {rect ? (
        (() => {
          const top = Math.max(rect.top - pad, 0);
          const left = Math.max(rect.left - pad, 0);
          const height = Math.min(rect.bottom + pad, vh) - top;
          const width = Math.min(rect.right + pad, vw) - left;
          return (
            <div
              style={{
                position: 'fixed',
                top,
                left,
                width: Math.max(width, 0),
                height: Math.max(height, 0),
                borderRadius: 8,
                boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
                border: '2px solid var(--color-primary-light-4, #4080ff)',
                pointerEvents: 'none',

              }}
            />
          );
        })()

      ) : (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)' }} />
      )}

      <div
        style={{
          ...tipStyle,
          pointerEvents: 'auto',
          background: '#fff',
          borderRadius: 8,
          boxSizing: 'border-box',
          padding: 18,
          boxShadow: '0 8px 28px rgba(0,0,0,0.22)',
        }}
      >
        <div style={{ fontSize: 15, fontWeight: 600, marginBottom: 8 }}>
          {index + 1}/{steps.length} · {step.title}
        </div>
        <div style={{ fontSize: 13, color: '#4e5969', lineHeight: 1.7, marginBottom: 16 }}>
          {step.desc}
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <a onClick={onClose} style={{ color: '#86909c', fontSize: 13, cursor: 'pointer' }}>
            跳过引导
          </a>
          <div>
            {index > 0 && (
              <Button size="small" style={{ marginRight: 8 }} onClick={() => setIndex(index - 1)}>
                上一步
              </Button>
            )}
            {last ? (
              <Button size="small" type="primary" onClick={onClose}>
                开始使用
              </Button>
            ) : (
              <Button size="small" type="primary" onClick={() => setIndex(index + 1)}>
                下一步
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Tour;
