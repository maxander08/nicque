// The canonical grabber: the one handle used to resize, hide and show a docked panel.
//   · open panel   drag to resize (clamped to the panel's minimum); drag well past the minimum to hide it on release
//   · hidden panel the same handle sits on the window edge; drag it inward (or press / click it) to show the panel
//   · keyboard     ← → resize, Shift = ×4, Home / End = min / max, Enter / Space = hide or show
//   · pointer      pointer capture, so tracking never lags or drops; no transitions while dragging
//   · touch        the visible pill is small; the hit area grows to 44 px on coarse pointers (standard.css, --grab-hit)
// Mobile / narrow windows: panels are overlay sheets of fixed width, so the grabber only hides and shows them.
import { useRef, useState } from 'react';
import { tr } from '../i18n';
import { PANEL, clampPanel, panelMax, panelMin, type PanelSide } from './panels';

export interface GrabberProps {
  side: PanelSide;
  open: boolean;
  width: number;
  /** Width of the other docked panel when it is open, else 0 (keeps the workspace at its minimum width). */
  otherWidth: number;
  /** false on overlay sheets: the grabber hides / shows but never resizes. */
  resizable: boolean;
  label: string;
  onWidth: (w: number) => void;
  onOpen: (open: boolean) => void;
}

const MOVED = 4; // px of travel before a press becomes a drag

export function Grabber({ side, open, width, otherWidth, resizable, label, onWidth, onOpen }: GrabberProps) {
  const drag = useRef<{ x0: number; w0: number; moved: boolean; wasOpen: boolean; raw: number } | null>(null);
  const [state, setState] = useState<'idle' | 'drag' | 'release'>('idle');
  const dir = side === 'left' ? 1 : -1; // +1 = pointer moving right grows a left panel
  const min = panelMin(side);
  const max = panelMax(side, typeof window === 'undefined' ? 1440 : window.innerWidth, otherWidth);

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x0: e.clientX, w0: open ? width : 0, moved: false, wasOpen: open, raw: open ? width : 0 };
    setState('drag');
    document.documentElement.classList.add('is-resizing');
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const dx = (e.clientX - d.x0) * dir;
    if (!d.moved && Math.abs(dx) < MOVED) return;
    d.moved = true;
    d.raw = d.w0 + dx;
    if (!resizable) { setState(dx < -PANEL.hideSlack && d.wasOpen ? 'release' : 'drag'); return; }
    if (!d.wasOpen) {
      // Showing: the panel appears as soon as the pointer has pulled out half the minimum width, then follows the pointer.
      if (d.raw >= min / 2) { if (!open) onOpen(true); onWidth(clampPanel(side, d.raw, window.innerWidth, otherWidth)); }
      return;
    }
    // Hiding is previewed (handle state) but applied on release, so the panel never unmounts mid-gesture.
    setState(d.raw < min - PANEL.hideSlack ? 'release' : 'drag');
    onWidth(clampPanel(side, d.raw, window.innerWidth, otherWidth));
  };
  const end = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    document.documentElement.classList.remove('is-resizing');
    setState('idle');
    if (!d) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    if (e.type === 'pointercancel') return;
    if (!d.moved) { onOpen(!open); return; }
    if (d.wasOpen && (resizable ? d.raw < min - PANEL.hideSlack : d.raw - d.w0 < -PANEL.hideSlack)) onOpen(false);
    else if (!d.wasOpen && !open && d.raw >= min / 4) onOpen(true);
  };
  const key = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const grow = (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) * dir;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(!open); return; }
    if (!open) { if (grow > 0) { e.preventDefault(); onOpen(true); } return; }
    if (!resizable) { if (grow < 0) { e.preventDefault(); onOpen(false); } return; }
    if (e.key === 'Home') { e.preventDefault(); onWidth(min); return; }
    if (e.key === 'End') { e.preventDefault(); onWidth(max); return; }
    if (grow) { e.preventDefault(); onWidth(clampPanel(side, width + grow * PANEL.step * (e.shiftKey ? 4 : 1), window.innerWidth, otherWidth)); }
  };

  return (
    <div
      className="grabber" data-side={side} data-open={open} data-state={state} data-resizable={resizable}
      role="separator" aria-orientation="vertical" tabIndex={0}
      aria-label={label}
      aria-valuenow={open ? width : 0} aria-valuemin={0} aria-valuemax={max}
      aria-expanded={open}
      title={open ? tr('Drag to resize. Drag further to hide.') : tr('Drag to show, or press Enter.')}
      onPointerDown={down} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onKeyDown={key}
    >
      <span className="grabber-pill" aria-hidden="true" />
    </div>
  );
}
