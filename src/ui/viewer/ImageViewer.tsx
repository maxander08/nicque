// Nicque's image viewer. The browser decodes the picture (so every format it can draw, animated GIF / WebP / APNG included, keeps
// working and keeps animating); Nicque owns the framing: the picture is never stretched, starts fitted to the frame, and can be
// zoomed (buttons, wheel, pinch, double-click, keys) and dragged. Zoom is a CSS transform on the one <img>, so a 100-megapixel photo
// is not re-encoded or copied: the browser decodes it once and the compositor scales it.
//
// SVG is shown through <img>, where the browser does not run its scripts or load its external resources. Pictures that sit on
// transparency are drawn over a neutral checkerboard that can be switched off.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { clamp, fitScale, stepZoom } from '../../core/viewer';
import { tr } from '../../i18n';
import { NoticeBtn, VBtn, VSep, VSpacer, ViewerBar, ViewerNotice, useElementSize, useFullscreen, useGestureZoom } from './parts';

type Fit = 'page' | 'width' | null;
const MIN_FACTOR = 0.05, MAX_ABS = 32;
/** Pictures with more pixels than this get a warning: the browser may take a while to decode them, and zoom will be slower. */
const LARGE_PIXELS = 50_000_000;

export default function ImageViewer({ src, name, width, height, actions, onFail }: { src: string; name: string; width?: number; height?: number; actions?: ReactNode; onFail?: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const img = useRef<HTMLImageElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [fit, setFit] = useState<Fit>('page');
  const [zoom, setZoom] = useState(1); // absolute scale, used when `fit` is null
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [grid, setGrid] = useState(true);
  const [fs, toggleFs] = useFullscreen(root);
  const box = useElementSize(frame);

  useEffect(() => { setState('loading'); setNat(null); setFit('page'); setPan({ x: 0, y: 0 }); }, [src, attempt]);

  // The picture's own size (an SVG with no size of its own reports 0 × 0: fall back to what the file's details say, then to a square).
  const w = nat?.w || width || 256, h = nat?.h || height || 256;
  const fitted = fitScale(box.w, box.h, w, h, fit === 'width' ? 'width' : 'page');
  // A small picture is shown at its own size rather than blown up to fill the frame.
  const base = fit === 'page' ? Math.min(1, fitted) : fit === 'width' ? fitted : zoom;
  const scale = clamp(base, MIN_FACTOR, MAX_ABS);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  // Keep the picture reachable: it may leave the frame, but never by more than all but 48 px of it.
  const limit = useCallback((p: { x: number; y: number }, s: number) => {
    const sw = w * s, sh = h * s, keep = 48;
    const lx = Math.max(0, (sw + box.w) / 2 - keep), ly = Math.max(0, (sh + box.h) / 2 - keep);
    return { x: clamp(p.x, -lx, lx), y: clamp(p.y, -ly, ly) };
  }, [w, h, box.w, box.h]);
  useLayoutEffect(() => { setPan((p) => { const l = limit(p, scale); return l.x === p.x && l.y === p.y ? p : l; }); }, [limit, scale]);

  /** Zoom to `next`, keeping the point (cx, cy) of the screen over the same point of the picture. */
  const zoomTo = useCallback((next: number, cx?: number, cy?: number) => {
    const el = frame.current;
    const s0 = scaleRef.current, s1 = clamp(next, MIN_FACTOR, MAX_ABS);
    if (s1 === s0) return;
    setPan((p) => {
      let ox = 0, oy = 0;
      if (el && cx !== undefined && cy !== undefined) { const r = el.getBoundingClientRect(); ox = cx - (r.left + r.width / 2); oy = cy - (r.top + r.height / 2); }
      const k = s1 / s0;
      return limit({ x: ox - (ox - p.x) * k, y: oy - (oy - p.y) * k }, s1);
    });
    scaleRef.current = s1;
    setFit(null); setZoom(s1);
  }, [limit]);
  useGestureZoom(frame, (f, cx, cy) => zoomTo(scaleRef.current * f, cx, cy), true);

  const reset = (mode: Fit) => { setFit(mode); setPan({ x: 0, y: 0 }); };
  const actual = () => { setPan({ x: 0, y: 0 }); setZoom(1); setFit(null); };

  // Drag to pan (mouse, pen and a single finger).
  const drag = useRef<{ id: number; x: number; y: number; px: number; py: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || state !== 'ready') return;
    drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    setPan(limit({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y }, scaleRef.current));
  };
  const onUp = (e: React.PointerEvent) => { if (drag.current?.id === e.pointerId) { drag.current = null; setDragging(false); } };
  const onDouble = (e: React.MouseEvent) => {
    if (fit === 'page' && scale < 1) zoomTo(1, e.clientX, e.clientY);
    else if (fit === 'page') zoomTo(2, e.clientX, e.clientY);
    else reset('page');
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = 40;
    switch (e.key) {
      case '+': case '=': zoomTo(stepZoom(scaleRef.current, 1, MIN_FACTOR, MAX_ABS)); break;
      case '-': zoomTo(stepZoom(scaleRef.current, -1, MIN_FACTOR, MAX_ABS)); break;
      case '0': reset('page'); break;
      case '1': actual(); break;
      case 'ArrowLeft': setPan((p) => limit({ ...p, x: p.x + step }, scaleRef.current)); break;
      case 'ArrowRight': setPan((p) => limit({ ...p, x: p.x - step }, scaleRef.current)); break;
      case 'ArrowUp': setPan((p) => limit({ ...p, y: p.y + step }, scaleRef.current)); break;
      case 'ArrowDown': setPan((p) => limit({ ...p, y: p.y - step }, scaleRef.current)); break;
      default: return;
    }
    e.preventDefault();
  };

  const failed = state === 'error';
  const pixels = nat ? nat.w * nat.h : (width ?? 0) * (height ?? 0);
  const label = fit === 'page' ? tr('Fit') : fit === 'width' ? tr('Width') : '';

  return (
    <div ref={root} className={`vw vw-image${fs ? ' fs' : ''}`} role="group" aria-label={tr('Image viewer')} onKeyDown={onKeyDown}>
      <ViewerBar label={tr('Image tools')}>
        <VBtn icon="minus" label={tr('Zoom out')} disabled={failed || scale <= MIN_FACTOR} onClick={() => zoomTo(stepZoom(scale, -1, MIN_FACTOR, MAX_ABS))} />
        <span className="vw-readout mono" aria-live="polite">{failed ? '—' : <>{label && <span className="vw-opt">{label} · </span>}{Math.round(scale * 100)}%</>}</span>
        <VBtn icon="plus" label={tr('Zoom in')} disabled={failed || scale >= MAX_ABS} onClick={() => zoomTo(stepZoom(scale, 1, MIN_FACTOR, MAX_ABS))} />
        <VSep />
        <VBtn icon="fitPage" label={tr('Fit to frame')} pressed={fit === 'page'} disabled={failed} onClick={() => reset('page')} />
        <VBtn icon="fitWidth" label={tr('Fit width')} pressed={fit === 'width'} disabled={failed} onClick={() => reset('width')} />
        <VBtn text="1:1" label={tr('Actual size')} pressed={fit === null && Math.abs(scale - 1) < 0.005} disabled={failed} onClick={actual} />
        <VSpacer />
        <VBtn icon="grid" label={tr('Transparency grid')} pressed={grid} disabled={failed} narrow="hide" onClick={() => setGrid(!grid)} />
        <VBtn icon="expand" label={tr('Toggle full screen')} pressed={fs} narrow="hide" onClick={toggleFs} />
      </ViewerBar>
      {pixels > LARGE_PIXELS && state !== 'error' && <p className="callout warn vw-note" role="status">{tr('This picture has {n} megapixels. It may load slowly, and zooming may be slower than usual.', { n: Math.round(pixels / 1e6) })}</p>}
      <div
        ref={frame} className={`vw-frame${grid ? ' grid' : ''}${dragging ? ' dragging' : ''}`} tabIndex={0} aria-label={name}
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} onDoubleClick={onDouble}
      >
        {!failed && (
          <img
            key={`${src}#${attempt}`} ref={img} src={src} alt={name} decoding="async" draggable={false}
            className={`vw-img${state === 'ready' ? ' ready' : ''}${scale >= 4 ? ' px' : ''}`}
            style={{ width: w, height: h, transform: `translate(calc(-50% + ${pan.x}px), calc(-50% + ${pan.y}px)) scale(${scale})` }}
            onLoad={(e) => { const t = e.currentTarget; setNat(t.naturalWidth > 0 ? { w: t.naturalWidth, h: t.naturalHeight } : null); setState('ready'); }}
            onError={() => { setState('error'); onFail?.(); }}
          />
        )}
        {state === 'loading' && <div className="vw-over"><ViewerNotice tone="loading" title={tr('Loading picture…')} /></div>}
        {failed && (
          <ViewerNotice tone="error" title={tr('This browser can’t draw this picture')} actions={<><NoticeBtn label={tr('Try again')} icon="redo" onClick={() => setAttempt((a) => a + 1)} />{actions}</>}>
            {tr('The file is damaged, or its format isn’t one this browser can decode.')}
          </ViewerNotice>
        )}
      </div>
    </div>
  );
}
