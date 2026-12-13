// Shared parts of every file viewer: the toolbar and its buttons, the loading / error / unsupported notice, and the three behaviours the
// viewers have in common (full screen, the size of an element, pinch and ctrl-wheel zoom). Format-specific viewers (PdfViewer,
// ImageViewer, CodeViewer, and the MediaPlayer) compose these so a PDF, a picture and a source file share their toolbar, their
// states and their actions, while keeping only the controls their format needs.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Icon } from '../icons';
import './viewer.css';
import { Button, Pressable } from '../glass/kit';

/** The toolbar of a viewer. Groups are separated with <VSep/>; items marked `narrow="hide"` on VBtn drop out on small frames. */
export function ViewerBar({ label, children }: { label: string; children: ReactNode }) {
  return <div className="vw-bar" role="toolbar" aria-label={label}>{children}</div>;
}
export const VSep = () => <span className="vw-sep" aria-hidden="true" />;
export const VSpacer = () => <span className="vw-spacer" aria-hidden="true" />;

export interface VBtnProps {
  icon?: string;
  /** Text shown instead of an icon (“1:1”). */
  text?: string;
  label: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  /** `hide`: the button is left out of a narrow frame (the same action is reachable another way, e.g. pinch). */
  narrow?: 'hide';
  flip?: boolean;
}
export function VBtn({ icon, text, label, onClick, pressed, disabled, narrow, flip }: VBtnProps) {
  return (
    <Pressable type="button" className={`vw-btn${narrow === 'hide' ? ' vw-opt' : ''}${flip ? ' flip' : ''}${text ? ' txt' : ''}`} aria-label={label} title={label} aria-pressed={pressed} disabled={disabled} onClick={onClick}>
      {text ?? <Icon name={icon ?? 'plus'} size={16} />}
    </Pressable>
  );
}

/**
 * What a viewer shows in place of its content when it is waiting or cannot continue. One shape for every format: a headline that names
 * the problem, one sentence that says why (and what is still possible), and only the actions that exist for this file.
 */
export function ViewerNotice({ tone, title, children, actions }: { tone: 'loading' | 'error' | 'info'; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className={`vw-notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'} aria-live={tone === 'error' ? 'assertive' : 'polite'}>
      {tone === 'loading' ? <span className="vw-spin" aria-hidden="true" /> : <Icon name="alert" size={20} />}
      <strong>{title}</strong>
      {children && <p>{children}</p>}
      {actions && <div className="vw-actions">{actions}</div>}
    </div>
  );
}
export function NoticeBtn({ label, onClick, icon }: { label: string; onClick: () => void; icon?: string }) {
  return <Button type="button" size="sm" onClick={onClick}>{icon && <Icon name={icon} size={13} />}{label}</Button>;
}

/** Full screen for one element; follows the browser (Esc leaves it without our button) and degrades to a no-op where it is not allowed. */
export function useFullscreen(ref: RefObject<HTMLElement | null>): [boolean, () => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const h = () => setOn(!!ref.current && document.fullscreenElement === ref.current);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, [ref]);
  const toggle = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen?.().catch(() => undefined);
  }, [ref]);
  return [on, toggle];
}

/**
 * The content box of an element, kept current. Zero until the first measurement. `mounted` says whether the element is in the tree: a
 * viewer that shows a notice first and its scroller later must pass it, or the hook would look once, find nothing, and never look again.
 */
export function useElementSize(ref: RefObject<HTMLElement | null>, mounted: unknown = true): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setSize((s) => (Math.abs(s.w - el.clientWidth) < 1 && Math.abs(s.h - el.clientHeight) < 1 ? s : { w: el.clientWidth, h: el.clientHeight }));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref, mounted]);
  return size;
}

/**
 * Two-finger pinch and ctrl/⌘ + wheel (which is how a trackpad pinch arrives) as a stream of zoom factors around a point. Listeners are
 * native and non-passive because a pinch has to cancel the browser's own page zoom. A single finger is left alone, so it still scrolls.
 */
export function useGestureZoom(ref: RefObject<HTMLElement | null>, onFactor: (factor: number, cx: number, cy: number) => void, plainWheel = false, mounted: unknown = true) {
  const cb = useRef(onFactor);
  cb.current = onFactor;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let last = 0;
    const dist = (t: TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    const mid = (t: TouchList) => [(t[0].clientX + t[1].clientX) / 2, (t[0].clientY + t[1].clientY) / 2] as const;
    const start = (e: TouchEvent) => { last = e.touches.length === 2 ? dist(e.touches) : 0; };
    const move = (e: TouchEvent) => {
      if (e.touches.length !== 2) return;
      e.preventDefault();
      const d = dist(e.touches);
      if (last > 0 && d > 0) { const [cx, cy] = mid(e.touches); cb.current(d / last, cx, cy); }
      last = d;
    };
    const end = (e: TouchEvent) => { last = e.touches.length === 2 ? dist(e.touches) : 0; };
    const wheel = (e: WheelEvent) => {
      if (!plainWheel && !e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      cb.current(Math.exp(-e.deltaY * unit * 0.0022), e.clientX, e.clientY);
    };
    el.addEventListener('touchstart', start, { passive: true });
    el.addEventListener('touchmove', move, { passive: false });
    el.addEventListener('touchend', end, { passive: true });
    el.addEventListener('touchcancel', end, { passive: true });
    el.addEventListener('wheel', wheel, { passive: false });
    return () => {
      el.removeEventListener('touchstart', start);
      el.removeEventListener('touchmove', move);
      el.removeEventListener('touchend', end);
      el.removeEventListener('touchcancel', end);
      el.removeEventListener('wheel', wheel);
    };
  }, [ref, plainWheel, mounted]);
}

