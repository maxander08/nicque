// Window size controls shared by every full-size view window (Display, Image, Meter, Place).
//   · "Enlarge / Shrink window"  toggles the dialog between its windowed size (the default) and the large size
//   · "Toggle full screen"       the browser's real full screen for the window
// Pressing Shrink while in browser full screen leaves full screen AND shrinks, so the control always does what its label says.
import { useCallback, useEffect, useState } from 'react';
import { Maximize2, Minimize2, Expand, Shrink } from 'lucide-react';
import { GButton, Tip } from './glass/kit';
import { useStore } from '../state/store';
import { tr } from '../i18n';

const toast = (m: string, k: 'ok' | 'info' | 'error' = 'ok') => useStore.getState().toast(m, k);

export function useWindowSize() {
  // Full-size views open windowed (880 × 600, bounded by the viewport); Enlarge fills the viewport.
  const [compact, setCompact] = useState(true);
  const [fs, setFs] = useState(false);
  useEffect(() => {
    const h = () => setFs(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);
  const toggleSize = useCallback(() => {
    if (document.fullscreenElement) { void document.exitFullscreen(); setCompact(true); return; }
    setCompact((c) => !c);
  }, []);
  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) { void document.exitFullscreen(); return; }
    setCompact(false);
    const el = document.querySelector<HTMLElement>('.modal.full');
    if (!el?.requestFullscreen) { toast(tr('This browser wouldn’t go full screen.'), 'info'); return; }
    void el.requestFullscreen().catch(() => toast(tr('This browser wouldn’t go full screen.'), 'info'));
  }, []);
  return { compact, fs, toggleSize, toggleFullscreen };
}

/** Header buttons of a full-size window. Pass the object returned by useWindowSize(). */
export function WindowSizeButtons({ w }: { w: ReturnType<typeof useWindowSize> }) {
  const shrinkLabel = !w.fs && w.compact ? tr('Enlarge window') : tr('Shrink window');
  const fsLabel = tr('Toggle full screen');
  return (
    <>
      <Tip label={shrinkLabel}>
        <GButton variant="ghost" size="icon" className="gl-tb" aria-label={shrinkLabel} data-testid="window-size" onClick={w.toggleSize}>
          {!w.fs && w.compact ? <Maximize2 /> : <Minimize2 />}
        </GButton>
      </Tip>
      <Tip label={fsLabel}>
        <GButton variant="ghost" size="icon" className="gl-tb" aria-label={fsLabel} aria-pressed={w.fs} data-testid="window-fullscreen" onClick={w.toggleFullscreen}>
          {w.fs ? <Shrink /> : <Expand />}
        </GButton>
      </Tip>
    </>
  );
}
