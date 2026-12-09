// The Projector's media player: one control bar for the files that play (audio and video), drawn with the app's own controls
// instead of the browser's. The bytes still play through a real <audio> / <video> element (so every format the browser can decode
// keeps working); only the chrome is ours: play / pause, elapsed / total time, a seek bar, mute and volume, a full-screen button
// for video and a “more” menu with the playback speed, looping and picture-in-picture.
//
// Keys (when the player has focus): Space or K play / pause · ← → skip 5 s · J L skip 10 s · ↑ ↓ volume · M mute ·
// F full screen (video) · 0–9 jump to 0–90 % · Home / End.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { tr } from '../i18n';
import { mediaProblem } from '../core/viewer';
import { Icon } from './icons';
import './viewer/viewer.css'; // shared keyframes and the loading ring
import './mediaplayer.css';

export interface MediaPlayerProps {
  kind: 'audio' | 'video';
  src: string;
  name: string;
  /** Length in seconds from the file's details; used when the browser can't tell (some streams report an unknown length). */
  duration?: number;
  /** Called once with a sentence that says why the file can't be played (the browser's own reason, in plain words). */
  onError: (message: string) => void;
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2];
// Volume, mute and speed carry over from one file to the next while the page is open.
const prefs = { volume: 1, muted: false, rate: 1 };

const pad = (n: number) => String(n).padStart(2, '0');
function clock(sec: number): string {
  const t = Math.floor(Number.isFinite(sec) && sec > 0 ? sec : 0);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

const SPK = 'M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z';
const GLYPH: Record<string, string> = {
  volHigh: `${SPK}M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11`,
  volLow: `${SPK}M15.5 9a4 4 0 0 1 0 6`,
  muted: `${SPK}M16 9.5l5 5M21 9.5l-5 5`,
  loop: 'M17 2.5l3 3-3 3M4 11.5v-2a4 4 0 0 1 4-4h12M7 21.5l-3-3 3-3M20 12.5v2a4 4 0 0 1-4 4H4',
  pip: 'M3 5h18v14H3zM12 12h6v4.5h-6z',
};
function Glyph({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={GLYPH[name] ?? ''} />
    </svg>
  );
}
function Kebab() {
  return (
    <svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">
      <circle cx="12" cy="5" r="1.7" /><circle cx="12" cy="12" r="1.7" /><circle cx="12" cy="19" r="1.7" />
    </svg>
  );
}

/** The area a pop-up may use: the window, narrowed by every scrolling or clipping ancestor (the Projector's music stage scrolls and would cut a menu off). */
function visibleBounds(from: HTMLElement | null) {
  const vv = window.visualViewport;
  let top = 0, bottom = vv ? vv.height : window.innerHeight;
  for (let el = from?.parentElement ?? null; el && el !== document.body; el = el.parentElement) {
    const o = getComputedStyle(el).overflowY;
    if (o === 'visible') continue;
    const r = el.getBoundingClientRect();
    top = Math.max(top, r.top); bottom = Math.min(bottom, r.bottom);
  }
  return { top, bottom };
}

export function MediaPlayer({ kind, src, name, duration: known, onError }: MediaPlayerProps) {
  const video = kind === 'video';
  const root = useRef<HTMLDivElement>(null);
  const media = useRef<HTMLMediaElement>(null);
  const [playing, setPlaying] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [time, setTime] = useState(0);
  const [dur, setDur] = useState(0);
  const [vol, setVol] = useState(prefs.volume);
  const [muted, setMuted] = useState(prefs.muted);
  const [rate, setRate] = useState(prefs.rate);
  const [loop, setLoop] = useState(false);
  const [menu, setMenu] = useState(false);
  const [place, setPlace] = useState<{ down: boolean; max?: number }>({ down: false });
  const menuRef = useRef<HTMLDivElement>(null);
  const [fs, setFs] = useState(false);
  const [idle, setIdle] = useState(false);
  const idleTimer = useRef(0);
  // The picture's own size (0 × 0 for a file whose video track this browser can't decode) and the room the window gives it.
  const [pic, setPic] = useState<{ w: number; h: number } | null>(null);
  const [room, setRoom] = useState<{ w: number; h: number } | null>(null);

  const total = dur || (known && Number.isFinite(known) ? known : 0);
  const canPip = video && typeof document !== 'undefined' && !!document.pictureInPictureEnabled;

  const sync = useCallback(() => {
    const m = media.current;
    if (!m) return;
    setTime(m.currentTime);
    setDur(Number.isFinite(m.duration) && m.duration > 0 ? m.duration : 0);
    const v = m as HTMLVideoElement;
    if (v.tagName === 'VIDEO' && m.readyState >= 1) setPic((p) => (p && p.w === v.videoWidth && p.h === v.videoHeight ? p : { w: v.videoWidth, h: v.videoHeight }));
  }, []);

  // A video is drawn at its own proportions: as large as the window allows without cropping or stretching, whether it is a wide film, a
  // square clip or a tall phone recording. The player frame takes the picture's shape, so the controls sit on the picture itself.
  useLayoutEffect(() => {
    const host = root.current?.parentElement;
    if (!video || !host) return;
    const measure = () => {
      const cs = getComputedStyle(host);
      const w = host.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      const h = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      setRoom((r) => (r && Math.abs(r.w - w) < 1 && Math.abs(r.h - h) < 1 ? r : { w, h }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    return () => ro.disconnect();
  }, [video]);

  // Attach the file, start from the remembered volume and speed, and give everything back when the file changes or the player goes
  // away: pausing and dropping `src` is what lets the browser free the decoder and the buffered data of a file we are done with.
  // (`src` is set here rather than as a prop so a React StrictMode remount, which runs this cleanup, attaches it again.)
  useEffect(() => {
    const m = media.current;
    if (!m) return;
    setPlaying(false); setWaiting(false); setTime(0); setDur(0); setPic(null);
    m.volume = prefs.volume; m.muted = prefs.muted; m.defaultPlaybackRate = m.playbackRate = prefs.rate;
    m.src = src;
    return () => { m.pause(); m.removeAttribute('src'); m.load(); };
  }, [src]);

  // Full screen follows the browser (Esc leaves it without going through our button).
  useEffect(() => {
    const h = () => setFs(document.fullscreenElement === root.current);
    document.addEventListener('fullscreenchange', h);
    return () => document.removeEventListener('fullscreenchange', h);
  }, []);

  // The “more” menu closes when something else is clicked.
  useEffect(() => {
    if (!menu) return;
    const down = (e: PointerEvent) => { if (!(e.target as Element | null)?.closest('.mp-more')) setMenu(false); };
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [menu]);

  // The menu opens upward by default and flips below the bar when there is no room above it; its height never exceeds the room it has.
  useLayoutEffect(() => {
    if (!menu) { setPlace({ down: false }); return; }
    const measure = () => {
      const m = menuRef.current, host = m?.parentElement;
      if (!m || !host) return;
      const r = host.getBoundingClientRect(), b = visibleBounds(root.current);
      const need = m.scrollHeight + 2, gap = 10, pad = 8;
      const up = r.top - gap - Math.max(b.top, 0) - pad, down = b.bottom - r.bottom - gap - pad;
      // In the Projector's music stage the menu drops below the bar (it would otherwise sit on top of the title and details).
      const flip = (!video && !!root.current?.closest('.ms-player') && down >= need) || (up < need && down > up);
      const room = Math.floor(flip ? down : up);
      setPlace((p) => (p.down === flip && p.max === (room < need ? Math.max(96, room) : undefined) ? p : { down: flip, max: room < need ? Math.max(96, room) : undefined }));
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [menu, video]);

  // Video controls fade out while it plays and the pointer is still.
  const wake = useCallback(() => {
    setIdle(false);
    window.clearTimeout(idleTimer.current);
    if (video) idleTimer.current = window.setTimeout(() => setIdle(true), 2600);
  }, [video]);
  useEffect(() => { wake(); return () => window.clearTimeout(idleTimer.current); }, [wake]);

  const toggle = () => {
    const m = media.current;
    if (!m) return;
    if (m.paused || m.ended) void m.play().catch(() => undefined); else m.pause();
  };
  const seekTo = (t: number) => {
    const m = media.current;
    if (!m) return;
    const max = total || m.duration || 0;
    const v = Math.max(0, max > 0 ? Math.min(max, t) : t);
    m.currentTime = v;
    setTime(v);
  };
  const skip = (d: number) => seekTo((media.current?.currentTime ?? 0) + d);
  const setVolume = (v: number) => {
    const m = media.current;
    if (!m) return;
    m.volume = Math.max(0, Math.min(1, v));
    m.muted = m.volume === 0 ? m.muted : false;
  };
  const toggleMute = () => { const m = media.current; if (m) m.muted = !m.muted; };
  const pickRate = (r: number) => {
    const m = media.current;
    if (m) m.defaultPlaybackRate = m.playbackRate = r;
    prefs.rate = r;
    setRate(r);
    setMenu(false);
  };
  const fullscreen = () => {
    const el = root.current;
    if (!el) return;
    if (document.fullscreenElement) void document.exitFullscreen();
    else void el.requestFullscreen?.().catch(() => undefined);
  };
  const pip = () => {
    const m = media.current as HTMLVideoElement | null;
    setMenu(false);
    if (!m) return;
    if (document.pictureInPictureElement) void document.exitPictureInPicture().catch(() => undefined);
    else void m.requestPictureInPicture?.().catch(() => undefined);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    wake();
    const t = e.target as HTMLElement;
    if (e.ctrlKey || e.metaKey || e.altKey || t.closest('.mp-menu')) return;
    const onButton = t.tagName === 'BUTTON';
    const onRange = t.tagName === 'INPUT';
    let handled = true;
    switch (e.key) {
      case ' ': if (onButton) return; toggle(); break;
      case 'k': case 'K': toggle(); break;
      case 'ArrowLeft': if (onRange) return; skip(-5); break;
      case 'ArrowRight': if (onRange) return; skip(5); break;
      case 'j': case 'J': skip(-10); break;
      case 'l': case 'L': skip(10); break;
      case 'ArrowUp': if (onRange) return; setVolume((media.current?.volume ?? vol) + 0.05); break;
      case 'ArrowDown': if (onRange) return; setVolume((media.current?.volume ?? vol) - 0.05); break;
      case 'm': case 'M': toggleMute(); break;
      case 'f': case 'F': if (!video) return; fullscreen(); break;
      case 'Home': if (onRange) return; seekTo(0); break;
      case 'End': if (onRange) return; seekTo(total); break;
      default:
        if (!onRange && /^[0-9]$/.test(e.key) && total > 0) seekTo((total * Number(e.key)) / 10);
        else handled = false;
    }
    if (handled) { e.preventDefault(); e.stopPropagation(); }
  };

  const onSeekKey = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); skip(e.key === 'ArrowLeft' ? -5 : 5); }
  };

  const shown = muted ? 0 : vol;
  const common = {
    preload: 'metadata' as const,
    loop,
    'aria-label': name,
    onPlay: () => setPlaying(true),
    onPause: () => { setPlaying(false); setWaiting(false); },
    onEnded: () => setPlaying(false),
    onWaiting: () => setWaiting(true),
    onPlaying: () => setWaiting(false),
    onCanPlay: () => setWaiting(false),
    onTimeUpdate: sync,
    onLoadedMetadata: sync,
    onLoadedData: sync,
    onResize: sync,
    onDurationChange: sync,
    onSeeked: sync,
    onVolumeChange: () => {
      const m = media.current;
      if (!m) return;
      setVol(m.volume); setMuted(m.muted);
      prefs.volume = m.volume; prefs.muted = m.muted;
    },
    onError: () => {
      const code = media.current?.error?.code;
      const why = mediaProblem(code);
      onError(
        why === 'decode' ? tr('The file is damaged, or it uses a codec this browser can’t decode.')
          : why === 'unsupported' ? (video ? tr('This browser has no decoder for this video’s format or codec. MP4 and MOV play only when their picture and sound use codecs the browser supports, usually H.264 with AAC.') : tr('This browser has no decoder for this audio format.'))
          : why === 'read' ? tr('The file couldn’t be read.')
          : tr('The file couldn’t be played.'),
      );
    },
  };

  const cls = ['mp', video ? 'video' : 'audio', video && pic && pic.h > pic.w ? 'tall' : '', playing ? 'playing' : '', waiting ? 'buffering' : '', idle ? 'idle' : '', menu ? 'open' : '', fs ? 'fs' : ''].filter(Boolean).join(' ');
  const noPicture = video && !!pic && (!pic.w || !pic.h);
  let frame: React.CSSProperties | undefined;
  if (video && !fs && pic && pic.w > 0 && pic.h > 0 && room && room.w > 0 && room.h > 0) {
    const k = Math.min(room.w / pic.w, room.h / pic.h);
    frame = { width: Math.max(1, Math.floor(pic.w * k)), height: Math.max(1, Math.floor(pic.h * k)), flex: 'none', margin: 'auto' };
  }
  const volName = muted || vol === 0 ? 'muted' : vol < 0.5 ? 'volLow' : 'volHigh';

  return (
    <div ref={root} className={cls} style={frame} role="group" aria-label={tr('Media player')} tabIndex={0} onKeyDown={onKeyDown} onPointerMove={wake} onPointerDown={wake}>
      {video ? (
        <div className="mp-screen" onClick={toggle} onDoubleClick={fullscreen}>
          <video ref={media as RefObject<HTMLVideoElement>} className="mp-video" playsInline disableRemotePlayback {...common} />
          {noPicture && <p className="mp-note" role="status">{tr('This browser can’t show this video’s picture, because its video format isn’t supported here. The sound may still play. Download the file to watch it elsewhere.')}</p>}
          {waiting && <span className="mp-wait" role="status" aria-label={tr('Buffering…')} />}
          {!playing && !noPicture && !waiting && <span className="mp-big" aria-hidden="true"><Icon name="play" size={26} /></span>}
        </div>
      ) : (
        <audio ref={media as RefObject<HTMLAudioElement>} {...common} />
      )}
      <div className="mp-bar">
        <button type="button" className="mp-play" aria-label={playing ? tr('Pause') : tr('Play')} title={playing ? tr('Pause') : tr('Play')} onClick={toggle}>
          <Icon name={playing ? 'pause' : 'play'} size={16} />
        </button>
        {waiting && !video && <span className="mp-wait inline" role="status" aria-label={tr('Buffering…')} />}
        <span className="mp-time mono" aria-hidden="true">{clock(time)} / {clock(total)}</span>
        <input
          type="range" className="mp-range mp-seek" aria-label={tr('Seek')}
          min={0} max={total || 1} step="any" value={Math.min(time, total || 1)} disabled={!total}
          aria-valuetext={tr('{a} of {b}', { a: clock(time), b: clock(total) })}
          style={{ '--p': `${total ? Math.min(100, (time / total) * 100) : 0}%` } as React.CSSProperties}
          onChange={(e) => seekTo(Number(e.target.value))} onKeyDown={onSeekKey}
        />
        <div className="mp-vol">
          <button type="button" className="mp-btn" aria-label={muted ? tr('Unmute') : tr('Mute')} title={muted ? tr('Unmute') : tr('Mute')} aria-pressed={muted} onClick={toggleMute}>
            <Glyph name={volName} />
          </button>
          <input
            type="range" className="mp-range mp-volume" aria-label={tr('Volume')}
            min={0} max={1} step={0.05} value={shown}
            style={{ '--p': `${shown * 100}%` } as React.CSSProperties}
            onChange={(e) => setVolume(Number(e.target.value))}
          />
        </div>
        {video && (
          <button type="button" className="mp-btn" aria-label={tr('Toggle full screen')} title={tr('Toggle full screen')} aria-pressed={fs} onClick={fullscreen}>
            <Icon name="fit" size={16} />
          </button>
        )}
        <div className="mp-more">
          <button type="button" className="mp-btn" aria-label={tr('More options')} title={tr('More options')} aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}>
            <Kebab />
          </button>
          {menu && (
            <div ref={menuRef} className={`menu-pop mp-menu${place.down ? ' down' : ''}`} style={place.max ? { maxHeight: place.max } : undefined} role="menu" aria-label={tr('More options')}>
              <div className="mp-menu-h">{tr('Playback speed')}</div>
              {SPEEDS.map((r) => (
                <button key={r} type="button" role="menuitemradio" aria-checked={r === rate} onClick={() => pickRate(r)}>
                  <span>{r === 1 ? tr('Normal') : `${r}×`}</span>
                  {r === rate && <Icon name="check" size={13} />}
                </button>
              ))}
              <div className="sep" />
              <button type="button" role="menuitemcheckbox" aria-checked={loop} onClick={() => { setLoop(!loop); setMenu(false); }}>
                <span className="mp-opt"><Glyph name="loop" size={14} />{tr('Repeat')}</span>
                {loop && <Icon name="check" size={13} />}
              </button>
              {canPip && (
                <button type="button" role="menuitem" onClick={pip}>
                  <span className="mp-opt"><Glyph name="pip" size={14} />{tr('Picture in picture')}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
