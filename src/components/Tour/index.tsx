import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@arco-design/web-react';

export interface TourStep {
  /** CSS 选择器，找不到就居中显示 */
  selector?: string;
  title: string;
  desc: string;
  /** 圈选区域的额外留白 */
  padding?: number;
}

interface TourProps {
  steps: TourStep[];
  visible: boolean;
  onClose: () => void;
}

const TOOLTIP_W = 340;

const Tour: React.FC<TourProps> = ({ steps, visible, onClose }) => {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const timer = useRef<number>(0);

  const measure = useCallback(() => {
    const step = steps[index];
    if (!step?.selector) {
      setRect(null);
      return;
    }
    const el = document.querySelector(step.selector) as HTMLElement | null;
    if (!el) {
      setRect(null);
      return;
    }
    el.scrollIntoView({ block: 'center', inline: 'center' });
    timer.current = window.setTimeout(() => {
      setRect(el.getBoundingClientRect());
    }, 220);
  }, [index, steps]);

  useEffect(() => {
    if (!visible) return;
    setIndex(0);
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    measure();
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.clearTimeout(timer.current);
    };
  }, [visible, measure]);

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
  const pad = step.padding ?? 6;
  const last = index === steps.length - 1;

  const tipStyle: React.CSSProperties = rect
    ? {
        position: 'fixed',
        top: Math.min(Math.max(rect.bottom + pad + 12, 16), window.innerHeight - 220),
        left: Math.min(Math.max(rect.left, 16), window.innerWidth - TOOLTIP_W - 16),
        width: TOOLTIP_W,
      }
    : {
        position: 'fixed',
        top: '38%',
        left: `calc(50% - ${TOOLTIP_W / 2}px)`,
        width: TOOLTIP_W,
      };

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 2000, pointerEvents: 'none' }}>
      {/* 遮罩 + 高亮 */}
      {rect ? (
        <div
          style={{
            position: 'fixed',
            top: rect.top - pad,
            left: rect.left - pad,
            width: rect.width + pad * 2,
            height: rect.height + pad * 2,
            borderRadius: 8,
            boxShadow: '0 0 0 9999px rgba(0,0,0,0.55)',
            border: '2px solid var(--color-primary-light-4, #4080ff)',
            pointerEvents: 'none',
            transition: 'all .25s ease',
          }}
        />
      ) : (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)' }} />
      )}

      <div
        style={{
          ...tipStyle,
          pointerEvents: 'auto',
          background: '#fff',
          borderRadius: 8,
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
