import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactElement } from 'react';
import { NesView } from '../nes/NesUI';
import { Surface3D } from './Surface3D';
import { fromPlain } from '../nes/convert';
import { matrix, num, type Row } from '../nes/model';
import { liveRows } from '../nes/store';
import { Markdown, MarkdownLogo, looksLikeMarkdown } from './Markdown';
import type { ModuleDef, NodeInst } from '../core/types';
import { SIZES } from '../core/types';
import { formatDuration, localizeDuration } from '../core/duration';
import { SETTING_PREFIX, defaultParams, faceName, faceTitle, isSquare, isThirdParty, nodeDims, portSide } from '../core/registry';
import { clamp, fmtNum, isImage, toText, unitFraction } from '../core/util';
import { engine, useNodeVer } from '../runtime/session';
import { getSensorState, subscribeSensors, sensorVersion } from '../runtime/sensors';
import { useSyncExternalStore } from 'react';
import { useStore } from '../state/store';
import { Icon } from './icons';
import { motion, tween } from './motion';
import { setShapeLive, shapeLive } from './shapeAnim';
import { EquationPlot } from './EquationPlot';
import { SeriesPlot } from './SeriesPlot';
import { BRAND_NAME, BrandLogo } from './brandlogos';
import { Cover, ThirdPartyFace, ThirdPartyPreview, videoTitle } from './ThirdParty';
import { PROVIDER_BY_TYPE, type MusicItem, type VideoItem } from '../core/thirdparty';
import { EngineSteps, LinAlgSteps } from './EngineSteps';
import { LaFace } from './LaFace';
import { EngineButtons, EngineFace } from './EngineFace';
import { EngineLines, engineExprBox } from './EngineMath';
import type { LaShow } from '../core/linalgshow';
import { calcView, laCat, laItems, laShowFor, type CalcView } from '../core/modules/engines';
import { baseDataObject } from '../core/nesobject';
import { LogicFace, LogicPreview } from './LogicFace';
import { GlobeView, MapView } from './PlaceViews';
import { fmtCoords, placeLabel, type Place } from '../core/geo';
import { FileFace, FilePreview, Thumb, useFileDrop } from './FilePanel';
import { FILE_KIND_BY_TYPE, fmtBytes, fmtDuration, type FileDescriptor } from '../core/files';
import { routeLabel } from '../core/convert';
import { formatDec, formatOptionsOf, toNumber as decNumber } from '../core/decimal';
import { readAmount, readSpan } from '../core/qtyamount';
import { formatUnit } from '../core/combined';
import { EQUATION_SIZE } from '../nes/sizes';
import { quantityRow, quantitySubRow } from '../core/qtynes';
import { termCount, termsOf } from '../core/modules/combinedkit';
import type { FileKindId } from '../core/files';
import { getLang, langInfo, normalizeLang, tr, trFace, trPlace } from '../i18n';
import { fmtClockDate, fmtClockTime, fmtCountdown } from '../i18n/format';
import { textGlyph } from './textGlyph';
import { AlgebraFace } from './AlgebraFace';
import { algOp } from '../core/modules/algebra';

const CALC_VIEW_NEXT: Record<CalcView, CalcView> = { all: 'graph', graph: 'expr', expr: 'result', result: 'all' };
const CALC_VIEW_NAME: Record<CalcView, string> = { all: 'Graph, expressions and results', graph: 'Graph only', expr: 'Expressions only', result: 'Results only' };
const CALC_VIEW_ICON: Record<CalcView, string> = { all: 'viewAll', graph: 'viewGraph', expr: 'viewExpr', result: 'viewResult' };

export const FAMILY_VAR: Record<string, string> = {
  sensor: '#ff2a2a', sense: '#6fd3ee', knowledge: '#a259ff', attention: '#f7c52b', fear: '#3ddc97', memory: '#86f0cc', apparatus: '#2fd6c0',
  emotion: '#ff8a50', behavior: '#f4f4f4', projector: '#2fd9cf', node: '#ffc933', strmod: '#6ee05a', data: '#e84dff', timekeeping: '#ff7ac6', quantity: '#b6e34a', file: '#3aa0ff', actor: '#ff9f43', engine: '#e6c48a', logic: '#ff6f91', gate: '#a5b4fc', info: '#7b8cff', workspace: '#c9a3ff', applemusic: '#ff4d5e', spotify: '#1ed760', tidal: '#ffffff',
  youtubemusic: '#ff0033', deezer: '#a238ff', soundcloud: '#ff5500', youtube: '#ff0033', vimeo: '#1ab7ea', x: '#ffffff', instagram: '#e1306c', tiktok: '#ffffff',
};

const TK_STATE: Record<string, string> = { idle: 'Ready', running: 'Running', paused: 'Paused', done: 'Done', stopped: 'Stopped', limit: 'Limit reached', armed: 'Armed', ringing: 'Ringing', snoozed: 'Snoozed' };

/** Glyph geometry. The art is drawn in a viewBox and scaled to its node, so a fixed viewBox stroke renders heavier in a big node than
 *  in a small one (a Sense glyph at 1.2× vs a Haptic glyph at 0.57×). Every glyph stroke is therefore specified in RENDERED pixels
 *  (GLYPH_STROKE = what a Sense node draws: 1.3 viewBox units at its 1.2× scale) and converted to viewBox units with the measured
 *  scale, so Sense, Audio, Haptic, Indicator, Light, Notify, Map and Globe all share one line weight at every node size and zoom. */
export const GLYPH_STROKE = 1.56;
const GLYPH_REF_SCALE = 1.2;
/** Resting brightness: every glyph idles at the same strength, activity raises it. */
const REST_LEVEL = 0.15;

/** Measured user-units-per-pixel of an svg with this viewBox (layout size, so canvas zoom does not change it). */
function useGlyphUnit(vbW: number, vbH: number) {
  const ref = useRef<SVGSVGElement>(null);
  const [u, setU] = useState(1 / GLYPH_REF_SCALE);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const read = () => {
      const w = el.clientWidth, h = el.clientHeight;
      if (!w || !h) return;
      const next = 1 / Math.min(w / vbW, h / vbH);
      setU((prev) => (Math.abs(prev - next) / prev > 0.005 ? next : prev));
    };
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [vbW, vbH]);
  return [ref, u] as const;
}

export function Art({ kind, level = REST_LEVEL, extra }: { kind: string; level?: number; extra?: number }) {
  const [ref, u] = useGlyphUnit(100, 70);
  const lv = clamp(Math.max(level, REST_LEVEL), 0, 1);
  const o = 0.32 + 0.68 * lv;
  const sw = GLYPH_STROKE * u;      // the Sense line weight, in viewBox units
  const k = GLYPH_REF_SCALE * u;    // 1 at the Sense scale: radii of dot glyphs
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: sw, strokeLinejoin: 'round' as const, opacity: o };
  let g: ReactElement | null = null;
  switch (kind) {
    case 'radial':
      g = <g {...common}>{Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <line key={i} x1={50 + Math.cos(a) * 20} y1={35 + Math.sin(a) * 20} x2={50 + Math.cos(a) * 28} y2={35 + Math.sin(a) * 28} />; })}</g>;
      break;
    case 'triangle': g = <polygon {...common} points="50,4 93,66 7,66" />; break;
    case 'lens': g = <path {...common} d="M8 35 Q50 -6 92 35 Q50 76 8 35Z" />; break;
    case 'frame': g = <rect {...common} x="14" y="8" width="72" height="54" rx="8" />; break;
    case 'cross': g = <g {...common}><line x1="22" y1="6" x2="78" y2="64" /><line x1="78" y1="6" x2="22" y2="64" /></g>; break;
    case 'dots':
      g = <g fill="currentColor" opacity={0.25 + 0.75 * clamp(level, 0, 1)}>{Array.from({ length: 8 * 11 }, (_, i) => { const x = i % 11, y = Math.floor(i / 11); const lit = (extra ?? 0) > x + y * 11; return <circle key={i} cx={10 + x * 8} cy={6 + y * 8.4} r={(lit ? 1.7 : 1) * k} opacity={lit ? 1 : 0.5} />; })}</g>;
      break;
    case 'grid':
      g = <g {...common}><rect x="10" y="8" width="80" height="54" />{[1, 2, 3, 4, 5, 6, 7].map((i) => <line key={i} x1={10 + i * 10} y1="8" x2={10 + i * 10} y2="62" />)}{[1, 2, 3, 4].map((i) => <line key={i} y1={8 + i * 10.8} x1="10" y2={8 + i * 10.8} x2="90" />)}</g>;
      break;
    case 'quad': g = <g {...common}><circle cx="36" cy="22" r="19" /><circle cx="64" cy="22" r="19" /><circle cx="36" cy="48" r="19" /><circle cx="64" cy="48" r="19" /></g>; break;
    case 'circle': g = <circle {...common} cx="50" cy="35" r="32" />; break;
    case 'fork': g = <path {...common} d="M50 66 V40 L18 6 M50 40 L82 6" />; break;
    case 'cycle':
      g = <g {...common}><circle cx="50" cy="35" r="26" strokeDasharray="3 4" />{[0, 1, 2].map((i) => { const a = -Math.PI / 2 + (i / 3) * Math.PI * 2; return <circle key={i} cx={50 + Math.cos(a) * 26} cy={35 + Math.sin(a) * 26} r="5" fill={i === (extra ?? 0) % 3 ? 'currentColor' : '#000'} />; })}</g>;
      break;
    case 'audio':
      g = <g fill="currentColor" opacity={o}>{Array.from({ length: 49 }, (_, i) => <circle key={i} cx={30 + (i % 7) * 6.7} cy={12 + Math.floor(i / 7) * 6.7} r={0.9 * k} />)}</g>;
      break;
    case 'haptic': g = <g {...common}><circle cx="50" cy="35" r="26" /><circle cx="50" cy="35" r="17" /><circle cx="50" cy="35" r="8" /></g>; break;
    case 'light': g = <path {...common} d="M10 35 L92 6 M10 35 L92 64" />; break;
    case 'notify': g = <g {...common}><path d="M30 52 H70 L64 42 V28 A14 14 0 0 0 36 28 V42 Z" /><path d="M44 58 H56" /></g>; break;
    default: return null;
  }
  return <svg ref={ref} className="art" viewBox="0 0 100 70" preserveAspectRatio="xMidYMid meet" aria-hidden="true">{g}</svg>;
}

/** The Indicator's dot: a ring that grows into a disc, drawn at the shared glyph line weight. */
function VitalGlyph({ l, color }: { l: number; color: string }) {
  const [ref, u] = useGlyphUnit(100, 40);
  return <svg ref={ref} className="art" viewBox="0 0 100 40" aria-hidden="true"><circle cx="50" cy="20" r={4 + l * 9} fill={l > 0.02 ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={GLYPH_STROKE * u} style={{ color }} /></svg>;
}

/** Type size of the line under a quantity, in px (the face's own 10.5px text, as NES). */
const SUB_SIZE = 11;
const QTY_NUM_SPLIT = /([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+|\s*×\s*10[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)?)/i;
const QTY_NUM_EXACT = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+|\s*×\s*10[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+)?$/i;

/** The face of a Quantities module: <amount><unit> in large type, and the SI value (or the unit's name) underneath. */
function QuantityFace({ text, sub, dim, hideSub, plain, math }: { text: string; sub: string; dim?: boolean; hideSub?: boolean; plain?: boolean; math?: boolean }) {
  // Quantities and the Unit Converter set the amount and its units as NES mathematics, at the Equation node's size (the Base Converter's digits stay plain).
  const mrow = useMemo(() => (math && !plain ? quantityRow(text) : null), [math, plain, text]);
  // The line under a quantity (= 1 × 10³⁰ cd) is set as NES too, its unit in unit style; a unit's name stays plain text.
  const srow = useMemo(() => (math && !plain ? quantitySubRow(sub) : null), [math, plain, sub]);
  if (mrow) {
    return (
      <div className={`qty ${dim ? 'idle' : ''}`}>
        <div className="qty-val qty-math" title={text} data-i18n-exempt="math"><NesView row={mrow} size={EQUATION_SIZE} label={text} /></div>
        {!hideSub && (srow
          ? <div className="qty-sub qty-sub-math" title={sub} data-i18n-exempt="math"><NesView row={srow} size={SUB_SIZE} label={sub} /></div>
          : <div className="qty-sub clamp1" title={sub}>{sub || ' '}</div>)}
      </div>
    );
  }
  // Split the whole text into number / unit runs so that every number is one colour and every unit another. A compound
  // time such as "1min 11s" has two amounts and two units; matching only the first amount left the second number
  // (and everything after the first one) in the unit colour.
  const parts = text.split(QTY_NUM_SPLIT).filter((s) => s !== '');
  const isNum = (s: string) => QTY_NUM_EXACT.test(s);
  const hasNum = parts.some(isNum);
  // Full-width CJK glyphs are roughly twice as wide as Latin digits/letters; weight them so Chinese durations shrink to fit.
  const n = [...text].reduce((w, ch) => w + (/[\u3000-\u9fff\uff00-\uffef]/.test(ch) ? 1.9 : 1), 0);
  return (
    <div className={`qty ${dim ? 'idle' : ''}`}>
      <div className={`qty-val ${n > 12 ? 'n3' : n > 9 ? 'n2' : ''}`} title={text}>{hasNum && !plain
        ? parts.map((s, i) => (isNum(s) ? <span key={i} className="qa">{s}</span> : <span key={i} className="qu">{s}</span>))
        : <span className="qa">{text}</span>}</div>
      {!hideSub && <div className="qty-sub clamp1" title={sub}>{sub || ' '}</div>}
    </div>
  );
}

/** What a Number Formatter is set to do, in a few words for under its number. */
function numFmtSub(mode: string, n: number): string {
  switch (mode) {
    case 'places': return n === 1 ? tr('1 decimal place') : tr('{n} decimal places', { n });
    case 'digits': return n > 0 ? tr('{n} sig. digits', { n }) : tr('All digits');
    case 'sci': return n > 0 ? tr('Sci · {n} sig. digits', { n }) : tr('Scientific');
    case 'eng': return n > 0 ? tr('Eng · {n} sig. digits', { n }) : tr('Engineering');
    default: return tr('Exact');
  }
}

/** The face of the File Converter: the route (IMG → PDF), the file it is working on, and what state it is in. */
function ConverterFace({ route, name, state, size, more }: { route: string; name: string; state: string; size?: number; more?: boolean }) {
  const label = state === 'working' ? tr('Converting…') : state === 'done' ? fmtBytes(size ?? 0) : state === 'error' ? tr('Error') : tr('Waiting for a file');
  return (
    <div className={`actor ac-${state}`}>
      <div className="ac-route" title={route}>{route}</div>
      {more && <div className="ac-name clamp1" title={name}>{name || ' '}</div>}
      {state === 'working' ? <div className="ac-bar" aria-hidden="true"><i /></div> : <div className="ac-state">{label}</div>}
    </div>
  );
}

/** What the Display shows on its node: a short look at the value. The expand button opens everything. */
function ProjectorFace({ view }: { view: Record<string, any> }) {
  const k = view.kind;
  const fs = Number(view.fontSize) > 0 ? { fontSize: Number(view.fontSize) } : undefined; // the Font size setting; 0 keeps the automatic size
  if (k === 'image') return <ImageCanvas img={view.image} />;
  if (k === 'number') { const n = String(view.text).length; return <div className={`big n${n > 8 ? 3 : n > 5 ? 2 : 1}`} style={fs}>{view.text}</div>; }
  if (k === 'plot') return <EquationPlot plot={view.plot} />;
  if (k === 'nes') return <div className="proj-nes" data-i18n-exempt="math">{(view.rows as Row[]).slice(0, 3).map((r, i) => <NesView key={i} row={r} size={Number(view.fontSize) > 0 ? Number(view.fontSize) : 14} />)}</div>;
  if (k === 'text' || k === 'data') return <div className="proj-text pre clamp4" style={fs}>{String(view.text ?? '').slice(0, 360)}</div>;
  // Every item the Display shows by name (a song, an album, any file) is drawn on the same three rows: the picture frame, the name,
  // and one detail line. The rows sit on the same lines whatever the content, so a song, a video and a program line up exactly.
  if (k === 'music') {
    const m = view.item as MusicItem;
    const by = [m.title, m.artist].filter(Boolean).join(' · ');
    return (
      <div className="pf">
        <div className="pf-slot"><Cover src={m.artwork} className="pf-frame sq" /></div>
        <span className="ff-name clamp1" title={by}>{m.title}</span>
        <span className="ff-meta pf-brand" title={BRAND_NAME[m.provider]}><BrandLogo id={m.provider} /></span>
      </div>
    );
  }
  if (k === 'video') {
    // A video from a third-party node sits in the same frame as a Video file's still: the picture alone, then its name and the service's logo.
    const m = view.item as VideoItem;
    const name = videoTitle(m);
    return (
      <div className="pf">
        <div className="pf-slot"><Cover src={m.thumbnail} video className="pf-frame sq" /></div>
        <span className="ff-name clamp1" title={[name, m.author].filter(Boolean).join(' · ')}>{name}</span>
        <span className="ff-meta pf-brand" title={BRAND_NAME[m.provider]}><BrandLogo id={m.provider} /></span>
      </div>
    );
  }
  if (k === 'file') {
    const f = view.file as FileDescriptor;
    const meta = view.present ? [f.ext.toUpperCase(), fmtBytes(f.size)].filter(Boolean).join(' · ') : tr('Not in this browser');
    return (
      <div className="pf">
        <div className="pf-slot">
          {view.image ? <span className={`pf-frame sq thumb${f.type === 'video' || f.mime?.startsWith('video/') ? ' vid' : ''}`}><Thumb img={view.image} /></span>
            : view.text !== undefined ? <span className="pf-frame fill text"><span className="proj-text pre clamp3">{String(view.text).slice(0, 240) || tr('(empty)')}</span></span>
            : <span className="pf-frame fill"><span className="ff-badge">{f.ext ? '.' + f.ext.toUpperCase() : '—'}</span></span>}
        </div>
        <span className="ff-name clamp1" title={f.name}>{f.name}</span>
        <span className="ff-meta" title={meta}>{meta}</span>
      </div>
    );
  }
  return <div className="empty" />;
}

export function ImageCanvas({ img }: { img: unknown }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c || !isImage(img)) return;
    c.width = img.w;
    c.height = img.h;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(img.data), img.w, img.h), 0, 0);
  }, [img]);
  return <canvas ref={ref} className="imgcv" />;
}

function Meter({ hist, auto }: { hist: number[]; auto: boolean }) {
  if (!hist || hist.length < 2) return <svg className="art" viewBox="0 0 100 40" aria-hidden="true"><line x1="0" y1="20" x2="100" y2="20" stroke="currentColor" opacity=".25" strokeWidth="1" /></svg>;
  let lo = 0, hi = 1;
  // An unchanging signal is drawn half way up. Widening the range by ±0.5 cannot do this for very large values
  // (at 2^53 and above, v ± 0.5 is v again, so the range stays empty and every point became NaN).
  let flat = false;
  if (auto) { lo = Math.min(...hist); hi = Math.max(...hist); if (lo === hi || hi - lo < 1e-9) { flat = true; lo -= 0.5; hi += 0.5; } }
  const pts = hist.map((v, i) => `${(i / (hist.length - 1)) * 100},${flat ? 20 : 36 - unitFraction(v, lo, hi) * 32}`).join(' ');
  return <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points={pts} fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
}

/** Where a size tween starts: the size it is at this very moment if one is already running, otherwise the size before the change. */
const shapeLiveOr = (id: string, prev: { w: number; h: number }) => shapeLive(id) ?? prev;

const sensorKey = (type: string, p: Record<string, unknown>) => (type === 'vision' ? p.source !== 'sim' : type === 'hearing' ? p.source !== 'sim' : false);

interface Props {
  node: NodeInst;
  def: ModuleDef;
  selected: boolean;
  conn: string;
  prefix: string;
  ro: boolean;
}

function NodeViewImpl({ node, def, selected, conn, prefix, ro }: Props) {
  useStore((s) => s.settings.language); // memoised view: re-render when the language changes
  const pinLabels = useStore((s) => s.settings.pinLabels !== false); // names of the setting pins, shown while the module is highlighted
  const parked = useStore((s) => s.settings.thirdParty === false && isThirdParty(node.type));
  const rid = prefix + node.id;
  const ver = useNodeVer(rid);
  const rt = engine.nodes.get(rid);
  const el = useRef<HTMLDivElement>(null);
  const view = (rt?.viewData ?? {}) as Record<string, any>;
  // Settings in effect: what a connected setting pin is driving, otherwise what the inspector says.
  const params = rt?.driven ? rt.live : node.params;
  const pinned = (key: string) => rt?.inputs[SETTING_PREFIX + key] !== undefined;
  // “Show details” (a setting with its own setting pin): the secondary lines of a Timekeeping, Files or Actors face.
  const more = params.details === true;
  const size = nodeDims(node, def);
  const sq = isSquare(node, def); // switched to the square shape (the Calculus Engine's shape button)
  const chip = def.size === 'chip';
  const col = FAMILY_VAR[def.family];
  const fire = rt?.lastFire ?? -1;
  const prevFire = useRef(fire);
  useSyncExternalStore(subscribeSensors, sensorVersion);
  const sensor = getSensorState(rid);

  useEffect(() => {
    if (fire !== prevFire.current && fire >= 0 && el.current && el.current.animate) {
      el.current.animate([{ boxShadow: `0 0 0 2px ${col}` }, { boxShadow: `0 0 0 2px transparent` }], { duration: 520, easing: 'cubic-bezier(0.2,0.8,0.2,1)' });
    }
    prevFire.current = fire;
  }, [fire, col]);
  void ver;

  // Growing into the square shape (and back): the frame is tweened between the two sizes, and the canvas follows the same numbers
  // so the wires stay attached to the pins while it moves. A change of pin count is not animated, only the shape button.
  const lastShape = useRef({ sq, w: size.w, h: size.h });
  const stopShape = useRef<() => void>(() => {});
  useLayoutEffect(() => {
    const prev = lastShape.current;
    lastShape.current = { sq, w: size.w, h: size.h };
    const node_ = el.current;
    if (prev.sq === sq || !node_ || (prev.w === size.w && prev.h === size.h)) return;
    stopShape.current();
    const from = shapeLiveOr(rid, prev);
    const to = { w: size.w, h: size.h };
    const put = (w: number, h: number) => { node_.style.width = `${w}px`; node_.style.height = `${h}px`; setShapeLive(rid, { w, h }); };
    put(from.w, from.h);
    stopShape.current = tween(motion.panel, (t) => put(from.w + (to.w - from.w) * t, from.h + (to.h - from.h) * t), undefined, () => { put(to.w, to.h); setShapeLive(rid, null); });
  }, [sq, size.w, size.h, rid]);
  useEffect(() => () => { stopShape.current(); setShapeLive(rid, null); }, [rid]);

  const status = rt?.status ?? { level: 'ok', message: '' };
  const upstream = engine.propagated.get(rid);
  const level = status.level !== 'ok' ? status.level : upstream ? 'warn' : 'ok';
  const msg = status.level !== 'ok' ? tr(status.message) : upstream ? tr('Waiting: upstream module “{name}” failed.', { name: upstream }) : '';
  const out = (p: string) => rt?.outputs[p]?.v;
  const title = faceTitle(def, params);
  const connected = new Set(conn ? conn.split(',') : []);

  const live = sensorKey(def.type, params) && sensor?.state === 'live';
  const dot = def.type === 'vision' || def.type === 'hearing' ? <span className={`dot ${live ? 'live' : ''}`} aria-hidden="true" /> : null;

  // An untouched default (“Note to self”) is not the user's text yet, so it follows the interface language.
  const shownDefault = (key: string, v: string) => {
    const d = (def.params.find((q) => q.key === key) as { default?: unknown } | undefined)?.default;
    return typeof d === 'string' && v === d ? tr(v) : v;
  };

  const provider = PROVIDER_BY_TYPE.get(def.type);
  const fileKind = FILE_KIND_BY_TYPE.get(def.type);
  const drop = useFileDrop(node.id, !fileKind || ro);
  const setParam = (patch: Record<string, unknown>, key?: string) => useStore.getState().setNodeParams(node.id, patch, key);

  let body: ReactElement | null = null;
  switch (def.type) {
    case 'touch': {
      const press = (e: React.PointerEvent<HTMLDivElement>, down: boolean) => {
        const r = e.currentTarget.getBoundingClientRect();
        engine.inject(rid, { x: clamp((e.clientX - r.left) / r.width, 0, 1), y: clamp((e.clientY - r.top) / r.height, 0, 1), press: down });
      };
      body = (
        <div className="pad" data-interactive role="application" aria-label={tr("Touch pad. Press or drag to send coordinates.")} style={{ touchAction: 'none' }}
          onPointerDown={(e) => { if (ro) return; e.currentTarget.setPointerCapture(e.pointerId); press(e, true); }}
          onPointerMove={(e) => { if (!ro && e.buttons) press(e, true); }}
          onPointerUp={(e) => { if (!ro) press(e, false); }} onPointerCancel={(e) => { if (!ro) press(e, false); }}>
          {out('press') === true && <i className="padDot" style={{ left: `${(Number(out('x')) || 0) * 100}%`, top: `${(Number(out('y')) || 0) * 100}%` }} />}
        </div>
      );
      break;
    }
    case 'switch':
      body = (
        <button className={`sw ${params.on ? 'on' : ''}`} data-interactive role="switch" aria-checked={!!params.on} aria-label={tr("Switch")} disabled={ro || pinned('on')}
          onClick={() => setParam({ on: !node.params.on })} onKeyDown={(e) => e.stopPropagation()} />
      );
      break;
    case 'setlanguage': {
      const li = langInfo(normalizeLang(params.language) ?? 'en');
      body = (
        <div className="lang-face" lang={li.tag}>
          <b>{li.native}</b>
          <span lang={langInfo(getLang()).tag}>{params.mode === 'signal' ? tr('on Apply signal') : tr('auto')}{pinned('language') ? ' · ' + tr('pin') : ''}</span>
        </div>
      );
      break;
    }
    case 'info':
      body = <div className="text-body pre clamp2">{String(params.text ?? '')}</div>;
      break;
    case 'motion': {
      const x = Number(out('x')), y = Number(out('y'));
      body = (
        <div className="cross" aria-hidden="true">
          <i /><b />
          {Number.isFinite(x) && Number.isFinite(y) && <u style={{ left: `${50 + clamp(x, -1, 1) * 40}%`, top: `${50 + clamp(y, -1, 1) * 40}%` }} />}
        </div>
      );
      break;
    }
    case 'device': body = <div className="dim-text clamp1">{trFace(String(out('name') ?? ''))}</div>; break;
    case 'keys': body = <div className="dim-text clamp1">{String(out('key') ?? '')}</div>; break;
    case 'text': body = typeof view.text === 'string' && looksLikeMarkdown(view.text) ? <div className="text-body clamp4"><Markdown source={view.text} /></div> : <div className="text-body pre clamp4">{view.text ?? ''}</div>; break;
    case 'image':
      body = (
        <div className="proj-wrap">
          {view.image ? <ImageCanvas img={view.image} /> : <div className="empty" />}
          {!ro && <button className="expand" data-interactive aria-label={tr("Open the image full size")} title={tr("Open the image full size")} onClick={() => useStore.getState().openDialog('image', rid)}><Icon name="expand" /></button>}
        </div>
      );
      break;
    case 'map': case 'globe': {
      const pl = view.place as Place | undefined;
      body = (
        <div className="place-wrap">
          {def.type === 'map'
            ? <MapView place={pl} fit={params.fit !== false} zoom={Number(params.zoom) || 16} marker={params.marker !== false} style={String(params.style ?? 'dark')} mode={String(params.mode ?? 'street')} labels={params.labels !== false} transit={params.transit !== false} quality={String(params.quality ?? 'auto')} />
            : <GlobeView place={pl} borders={params.borders !== false} grid={params.grid !== false} marker={params.marker !== false} spin={params.spin === true} mode={String(params.mode ?? 'street')} labels={params.labels !== false} quality={String(params.quality ?? 'auto')} />}
          {!pl && view.state === 'loading' && <div className="place-note">{tr('Looking up…')}</div>}
          {more && pl && <div className="place-cap"><b className="clamp1" title={placeLabel(pl, getLang())}>{placeLabel(pl, getLang())}</b><span className="clamp1">{fmtCoords(pl.lat, pl.lon)}</span></div>}
          {!ro && <button className="expand" data-interactive aria-label={tr(def.type === 'map' ? "Open the map full size" : "Open the globe full size")} title={tr(def.type === 'map' ? "Open the map full size" : "Open the globe full size")} onClick={() => useStore.getState().openDialog(def.type === 'map' ? 'map' : 'globe', rid)}><Icon name="expand" /></button>}
        </div>
      );
      break;
    }
    case 'tp-applemusic': case 'tp-spotify': case 'tp-tidal': case 'tp-youtubemusic': case 'tp-deezer': case 'tp-soundcloud':
    case 'tp-youtube': case 'tp-vimeo': case 'tp-x': case 'tp-instagram': case 'tp-tiktok': body = <ThirdPartyFace view={view} video={provider?.medium === 'video'} />; break;
    case 'projector':
      body = (
        <div className="proj-wrap">
          <ProjectorFace view={view} />
          {!ro && <button className="expand" data-interactive aria-label={tr("Open the Display full size")} title={tr("Open the Display full size")} onClick={() => useStore.getState().openDialog('projector', rid)}><Icon name="expand" /></button>}
        </div>
      );
      break;
    case 'meter':
      body = view.plot || view.series ? (
        <div className="meter-wrap">
          {view.plot ? <EquationPlot plot={view.plot} /> : <SeriesPlot series={view.series} />}
          {!ro && <button className="expand" data-interactive aria-label={tr("Open graph full size")} onClick={() => useStore.getState().openDialog('meter', rid)}><Icon name="expand" /></button>}
        </div>
      ) : (
        <div className="meter-wrap">
          <Meter hist={view.hist} auto={params.auto !== false} />
          {!ro && <button className="expand" data-interactive aria-label={tr("Open graph full size")} title={tr("Open graph full size")} onClick={() => useStore.getState().openDialog('meter', rid)}><Icon name="expand" /></button>}
        </div>
      );
      break;
    case 'graph2d': case 'graph3d': {
      // The compact graph of the node: the curves, or the surface as a still picture. The expand button opens the full-size graph (pan, turn, zoom; its
      // window has the full-screen button). Nothing runs here but the drawing, and it goes with the node.
      const three = def.type === 'graph3d';
      const gtip = tr('Open graph full size');
      body = (
        <div className="meter-wrap graph-node">
          {three ? (view.surf ? <Surface3D surf={view.surf} quality={String(params.quality ?? 'auto')} /> : <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><path d="M8 26 L34 12 L62 20 L90 8 M8 34 L34 22 L62 30 L90 18 M8 26 L8 34 M34 12 L34 22 M62 20 L62 30 M90 8 L90 18" fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" opacity=".45" /></svg>)
            : (view.plot ? <EquationPlot plot={view.plot} /> : <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,30 18,25 36,13 50,9 64,13 82,25 100,30" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" opacity=".45" /></svg>)}
          {!ro && (
            <EngineButtons items={[
              { id: 'shape', cls: 'shape', pressed: sq, label: sq ? tr("Return to the default shape") : tr("Make the module square"), onClick: () => useStore.getState().toggleSquare(node.id), children: <Icon key={sq ? 'tall' : 'sq'} name={sq ? 'shapeTall' : 'shapeSquare'} /> },
              { id: 'open', label: gtip, onClick: () => useStore.getState().openDialog('meter', rid), children: <Icon name="expand" /> },
            ]} />
          )}
        </div>
      );
      break;
    }
    case 'engine-calculus': {
      // The View setting: everything, the graph alone, the expressions alone or the results alone. The expressions and results are written to the
      // right of the graph (below it on the square module); alone, they have the whole face.
      const cv: CalcView = calcView(params);
      const lines = (cv === 'expr' ? view.showL : cv === 'result' ? view.showR : view.show) as Row[] | undefined;
      const showGraph = cv === 'all' || cv === 'graph', showText = cv !== 'graph', textOn = showText && Array.isArray(lines) && lines.length > 0;
      const nextView = CALC_VIEW_NEXT[cv];
      const viewTip = tr('View: {name}. Press to show {next}.', { name: tr(CALC_VIEW_NAME[cv]), next: tr(CALC_VIEW_NAME[nextView]) });
      const cap = showGraph ? 4 : 5; // lines of text that fit beside a graph, or alone
      const dim3 = params.dim === '3d';
      const exprBox = engineExprBox(size.w, size.h, { ro, graph: showGraph });
      body = (
        <EngineFace
          ctl={!ro}
          className={`calc-face view-${cv}${cv === 'all' ? ' with-expr' : ''}${showText && !showGraph ? ' only' : ''}`}
          graphClassName="calc-graph"
          exprClassName="calc-expr"
          graph={showGraph ? (view.surf ? <Surface3D surf={view.surf} quality={String(params.quality ?? 'auto')} /> : view.plot ? <EquationPlot plot={view.plot} /> : <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true"><polyline points="0,30 18,25 36,13 50,9 64,13 82,25 100,30" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" opacity=".45" /></svg>) : undefined}
          expr={showText ? (
            <div className="eng-lines" data-i18n-exempt="math">
              {textOn
                ? <EngineLines rows={lines as Row[]} cap={cap} availW={exprBox.availW} availH={exprBox.availH} tone={cv === 'result' ? 'result' : undefined} parts={cv === 'all' && Array.isArray(view.showL) && Array.isArray(view.showR) ? { lhs: view.showL as Row[], rhs: view.showR as Row[], rel: (view.showRel as string[] | undefined) ?? [] } : undefined} />
                : <span className="calc-none" aria-hidden="true">—</span>}
            </div>
          ) : undefined}
        >
          {!ro && <EngineSteps node={node} />}
          {!ro && (
            <EngineButtons items={[
              { id: 'view', cls: 'view', label: viewTip, onClick: () => useStore.getState().setNodeParams(node.id, { view: nextView, showExpr: true }, 'view'), children: <Icon key={cv} name={CALC_VIEW_ICON[cv]} /> },
              { id: 'dim', cls: 'dim', pressed: dim3, label: dim3 ? tr("Show the graph in 2D") : tr("Show the graph in 3D"), onClick: () => useStore.getState().setNodeParams(node.id, { dim: dim3 ? '2d' : '3d' }, 'dim'), children: <span className="dim-label" aria-hidden="true">{dim3 ? '3D' : '2D'}</span> },
              { id: 'shape', cls: 'shape', pressed: sq, label: sq ? tr("Return to the default shape") : tr("Make the module square"), onClick: () => useStore.getState().toggleSquare(node.id), children: <Icon key={sq ? 'tall' : 'sq'} name={sq ? 'shapeTall' : 'shapeSquare'} /> },
              { id: 'open', label: tr("Open graph full size"), onClick: () => useStore.getState().openDialog('meter', rid), children: <Icon name="expand" /> },
            ]} />
          )}
        </EngineFace>
      );
      break;
    }
    case 'engine-linalg': {
      // The operation with its matrices (or vectors) and its result at the centre of the face; the steppers keep the row below it.
      const items = laItems(params);
      const show = (view.show ?? laShowFor(params, items, undefined)) as LaShow;
      body = <LaFace node={node} show={show} hasResult={!!view.main} vectors={view.vectors} dim={view.dim === '3d' ? '3d' : '2d'} cat={laCat(params)} ro={ro} sq={sq} width={size.w} height={size.h} steps={<LinAlgSteps node={node} />} onOpen={() => useStore.getState().openDialog('meter', rid)} />;
      break;
    }
    case 'matrix': case 'vector': {
      // The matrix or vector itself, in the colour of the module: from what it last sent out, or from its settings before it has run.
      const rows: Row[] = view.nes ?? baseDataObject(def.type as 'matrix' | 'vector', params)?.nes ?? [];
      body = <div className="text-body nes-obj">{rows.length ? <NesView row={rows[0]} size={14} /> : <span className="ph"><NesView row={def.type === 'vector' ? VEC_PLACEHOLDER : LA_PLACEHOLDER} size={14} /></span>}</div>;
      break;
    }
    case 'equation': {
      // The equation is drawn from its structure (fractions, powers, roots) with the Mono glyphs, never as a raw string.
      const rows = liveRows(String(params.expr ?? ''), params.nes).rows;
      body = <div className="text-body eq nes-face">{rows.length ? rows.slice(0, 2).map((r, i) => <NesView key={i} row={r} size={EQUATION_SIZE} />) : <span className="ph"><NesView row={EQ_PLACEHOLDER} size={EQUATION_SIZE} /></span>}</div>;
      break;
    }
    case 'audio': body = <Art kind="audio" level={view.mute ? 0 : (view.amp ?? 0) * (rt?.evals ? 1 : 0)} />; break;
    case 'haptic': body = <Art kind="haptic" />; break;
    case 'vital': {
      const l = view.level ?? 0;
      body = <VitalGlyph l={l} color={vitalColor(view.color)} />;
      break;
    }
    case 'light': body = <div style={{ color: vitalColor(view.color), height: '100%' }}><Art kind="light" level={view.level ?? 0} /></div>; break;
    case 'notify': body = <Art kind="notify" level={view.n ? 1 : 0} />; break;
    case 'color':
      body = <i className="color-face" style={{ background: view.hex ?? '#2060ff' }} />;
      break;
    case 'clock': body = (
      <div className={`clock ${view.day === false ? 'night' : ''}`}>
        <div className={`clock-time ${String(view.time ?? '').length > 12 ? 'long' : ''}`}>{view.time !== undefined ? fmtClockTime(String(view.time)) : '--:--'}</div>
        <div className="clock-city clamp1">{trPlace(String(view.city ?? String(params.city ?? '').split(',')[0]))}</div>
        {more && <div className="clock-date clamp1">{view.date ? fmtClockDate(String(view.date)) : ''}</div>}
        {more && <div className="clock-zone clamp1">{view.offset ?? ''}</div>}
      </div>
    ); break;
    case 'timer': body = (
      <div className={`tk ${view.state ?? 'idle'}`}>
        <div className={`tk-time ${String(view.time ?? '').length > 9 ? 'long' : ''}`}>{view.time ?? '--:--.---'}</div>
        {more && <div className="tk-bar" aria-hidden="true"><i style={{ width: `${clamp(Number(view.progress) || 0, 0, 1) * 100}%` }} /></div>}
        <div className="tk-state">{tr(TK_STATE[view.state ?? 'idle'])}{more && Number(view.count) > 0 ? ` · ${view.count}×` : ''}</div>
      </div>
    ); break;
    case 'alarm': {
      // Size the face from the text actually shown: before the first run `view.time` is empty, but the
      // placeholder is 12 characters wide and was clipped at the full size.
      const alarmText = view.time !== undefined ? fmtClockTime(String(view.time)) : '--:--:--.---';
      body = (
      <div className={`tk ${view.state ?? ''}`}>
        <div className={`tk-time ${alarmText.length > 9 ? 'long' : ''}`}>{alarmText}</div>
        <div className="tk-state">{tr(TK_STATE[view.state ?? 'armed'])}</div>
        {more && <div className="tk-sub clamp1">{view.countdown ? fmtCountdown(String(view.countdown)) : ' '}</div>}
        {more && <div className="tk-sub clamp1">{trPlace(String(view.place ?? String(params.city ?? '').split(',')[0]))}</div>}
      </div>
      ); break;
    }
    case 'stopwatch': body = (
      <div className={`tk ${view.state ?? 'stopped'}`}>
        <div className={`tk-time ${String(view.time ?? '').length > 9 ? 'long' : ''}`}>{view.time ?? '00:00.000'}</div>
        <div className="tk-state">{tr(TK_STATE[view.state ?? 'stopped'])}</div>
        {more && <div className="tk-sub clamp1">{Number(view.laps) > 0 ? tr('Lap {n} · {t}', { n: String(view.laps), t: String(view.lap) }) : ' '}</div>}
      </div>
    ); break;
    case 'engine-algebra': body = <AlgebraFace view={view} params={params} width={size.w} height={size.h} />; break;
    case 'comment': body = <div className="text-body note clamp3">{shownDefault('text', String(params.text ?? ''))}</div>; break;
    case 'sense': body = <Art kind="radial" level={view.level ?? 0.15} />; break;
    case 'knowledge': body = <Art kind="triangle" level={out('score') !== undefined ? Number(out('score')) : 0.3} />; break;
    case 'imagination': body = <Art kind="lens" level={out('confidence') !== undefined ? Number(out('confidence')) : 0.3} />; break;
    case 'attention': body = <Art kind="frame" level={(view.index ?? -1) >= 0 ? 1 : 0.2} />; break;
    case 'fear': body = <Art kind="cross" level={view.fear ?? 0.15} />; break;
    case 'memory': body = <Art kind="dots" level={0.5} extra={view.count ?? 0} />; break;
    case 'emotion': body = <Art kind="quad" level={view.a ?? 0.15} />; break;
    case 'reward': body = <Art kind="circle" level={clamp(Math.abs(view.r ?? 0), 0, 1) || 0.15} />; break;
    case 'decision': body = <Art kind="fork" level={(view.best ?? -1) >= 0 ? 1 : 0.2} />; break;
    case 'state': body = <><Art kind="cycle" level={0.7} extra={Math.max(0, Number(out('index')) || 0)} /><div className="state-name clamp1">{view.state ?? ''}</div></>; break;
    case 'compound': body = <Art kind="grid" level={0.4} />; break;
    case 'actor-fileconv': body = (
      <ConverterFace route={String(view.route ?? routeLabel(params.from as FileKindId, params.to as FileKindId, String(params.format)))} name={String(view.name ?? '')} state={String(view.state ?? 'idle')} size={Number(view.size) || 0} more={more} />
    ); break;
    case 'actor-unitconv': {
      // Time said the way you say it (2h 40min) is written in the interface language, as on the Time module's face.
      const said = (t: string, on: unknown) => (on ? localizeDuration(t) : t);
      const idle = params.group === 'time' && params.from === 'hms'
        ? (() => { const a = readSpan(params.span, params.spanNes); return a.ok ? formatDuration(decNumber(a.dec), { compact: true, plain: true }) : String(params.span ?? ''); })()
        : `${fmtNum(Number(params.amount), 6)}${params.group === 'combined' ? formatUnit(termsOf(params, 'f', termCount(params.fn))) : params.from}`;
      body = (
        <QuantityFace math text={view.text !== undefined ? said(String(view.text), view.said) : params.group === 'time' && params.from === 'hms' ? localizeDuration(idle) : idle} sub={view.src !== undefined ? `← ${said(String(view.src), view.saidSrc)}` : ''} dim={view.text === undefined} hideSub={!more} />
      );
      break;
    }
    case 'actor-numfmt': {
      const shown = typeof view.text === 'string' ? view.text : (() => { const a = readAmount(params.value, params.valueNes); return a.ok ? formatDec(a.dec, formatOptionsOf(params)).text : String(params.value); })();
      body = <QuantityFace math text={shown} sub={numFmtSub(String(view.mode ?? params.mode), Number(view.n ?? params.n))} dim={view.text === undefined} hideSub={!more} />;
      break;
    }
    case 'actor-baseconv': body = (
      <QuantityFace text={String(view.text ?? params.value)} sub={tr('Base {a} → {b}', { a: Number(view.from ?? params.from), b: Number(view.to ?? params.to) })} dim={view.text === undefined} hideSub={!more} plain />
    ); break;
    default: body = def.family === 'logic' ? <LogicFace node={node} def={def} view={view} h={size.h} ro={ro} params={params} /> : fileKind ? <FileFace node={node} kind={fileKind} ro={ro} more={more} /> : def.family === 'quantity' ? <QuantityFace math text={def.type === 'qty-time' ? localizeDuration(String(view.text ?? def.chip?.(params) ?? '')) : String(view.text ?? def.chip?.(params) ?? '')} sub={tr(String(view.sub ?? ''))} dim={view.text === undefined} /> : null;
  }

  // The Meter's latest value is drawn in the title row, level with its name (switch it off with the “Show number” setting).
  const meterNum = def.type === 'meter' && view.series && params.showNumber !== false
    ? (view.series.shape === 'wave' && view.series.span ? fmtDuration(view.series.span) : view.series.note ? tr(String(view.series.note).replace(/^\d+\s/, '') === 'lines' ? '{n} lines' : String(view.series.note).replace(/^\d+\s/, '') === 'files' ? '{n} files' : '{n} values', { n: String(view.series.note).split(' ')[0] }) : '')
    : def.type === 'meter' && !view.plot && params.showNumber !== false
    ? (view.lastText !== undefined ? String(view.lastText) : view.last !== undefined ? String(view.last) : '')
    : def.type === 'engine-calculus' ? String(view.short ?? '')
    : def.type === 'engine-linalg' ? trFace(String(view.short ?? ''))
    // The Algebra Engine names its operation in the same upper-right slot (“Evaluate”, “Solve” …), marked ≈ when the result is a decimal.
    : def.type === 'engine-algebra' ? `${view.approx ? '≈ ' : ''}${tr(String(view.label ?? algOp(params).label))}` : '';

  // Base Data chips show the value they last emitted, so a converted Input shows as what it became.
  const chipText = (def.family === 'data' && typeof view.chip === 'string' ? view.chip : def.chip?.(params)) ?? '';

  const style = { transform: `translate(${node.x}px, ${node.y}px)`, width: size.w, height: size.h, ['--c' as string]: col } as React.CSSProperties;
  const classes = ['node', `f-${def.family}`, chip ? 'chip' : '', sq ? 'sq' : '', def.type === 'engine-algebra' ? 'alg-node' : '', `sz-${def.size}`, selected ? 'sel' : '', drop.over ? 'drop-over' : '', level === 'error' ? 'err' : level === 'warn' ? 'warn' : '', node.disabled || parked ? 'off' : ''].filter(Boolean).join(' ');

  const portEls = (dir: 'in' | 'out') => {
    const list = dir === 'in' ? def.inputs : def.outputs;
    return list.map((p) => {
      const side = portSide(p, dir);
      const group = list.filter((q) => portSide(q, dir) === side);
      const f = (group.indexOf(p) + 1) / (group.length + 1);
      const pos: React.CSSProperties = side === 'top' || side === 'bottom' ? { left: `${f * 100}%` } : { top: `${f * 100}%` };
      const portDot = <i key={dir + p.id} className={`port ${side} ${connected.has(`${dir}:${p.id}`) ? 'on' : ''}`} data-pk={`${dir}:${p.id}`} style={pos} aria-hidden="true" />;
      // Every pin carries its name, drawn next to it while the module is hovered or selected (Workspace settings → Setting pin names).
      // The name's outline is dashed for an input pin and solid for an output pin.
      if (!pinLabels) return portDot;
      return [portDot, <span key={`${dir}${p.id}:label`} className={`pin-label ${side} ${dir === 'in' ? 'is-in' : 'is-out'} ${connected.has(`${dir}:${p.id}`) ? 'on' : ''}`} style={pos} aria-hidden="true">{p.label || p.param || p.id}</span>];
    });
  };

  return (
    <div ref={el} className={classes} data-node={node.id} style={style} aria-label={tr(selected ? '{name} module, selected' : '{name} module', { name: def.name })} title={level !== 'ok' ? msg : undefined} {...drop.handlers}>
      {chip ? (
        <div className="chip-row">
          <span className="chip-glyph">{textGlyph(def.glyph)}</span>
          <span className="chip-val" title={chipText}>{chipText}</span>
        </div>
      ) : (
        <>
          <div className="node-title">
            {dot}
            {provider ? <span className="t brand" title={title}><BrandLogo id={provider.id} /></span> : <span className="t" title={title}>{title}</span>}
            {meterNum !== '' && <span className="meter-num" title={meterNum}>{meterNum}</span>}
            {level !== 'ok' && <span className={`mark ${level}`} aria-label={level === 'error' ? tr("Error") : tr("Warning")}>{level === 'error' ? '×' : '!'}</span>}
          </div>
          <div className="node-body">{body}</div>
        </>
      )}
      {chip && level !== 'ok' && <span className={`mark chipmark ${level}`}>{level === 'error' ? '×' : '!'}</span>}
      {portEls('in')}
      {portEls('out')}
    </div>
  );
}

function vitalColor(c: string | undefined) {
  return { red: '#ff3b30', green: '#3ddc97', cyan: '#2fd9cf', yellow: '#ffc933', white: '#f4f4f4' }[c ?? 'white'] ?? '#f4f4f4';
}

export const NodeView = memo(NodeViewImpl);
export { toText };


const LA_PLACEHOLDER = [matrix(2, 2, ['1', '0', '0', '1'].map((v) => [num(v)]))];
const VEC_PLACEHOLDER = [{ ...matrix(3, 1, ['1', '2', '3'].map((v) => [num(v)])), a: { r: 3, c: 1, d: '[', k: 'vec' } }];
const EQ_PLACEHOLDER = fromPlain('y = sin(x)').row;
// The Algebra Engine's library preview: a symbolic equation and its solution (static, not computed: the live face is AlgebraFace).
const ALG_PLACEHOLDER_IN = fromPlain('x^2 - 5x + 6 = 0').row;
const ALG_PLACEHOLDER_OUT = fromPlain('x = 2, 3').row;
const EQ_CHIP = fromPlain('y=x').row;
const PREVIEW_ART: Record<string, string> = { sense: 'radial', knowledge: 'triangle', imagination: 'lens', attention: 'frame', fear: 'cross', memory: 'dots', emotion: 'quad', reward: 'circle', decision: 'fork', state: 'cycle', compound: 'grid', audio: 'audio', haptic: 'haptic', light: 'light', notify: 'notify' };

/** Static miniature of a module for the library and drag ghost. */
export const previewSize = (def: ModuleDef) => SIZES[def.type === 'equation' ? 'chip' : def.size];

export function PreviewNode({ def, scale = 0.78, fillH }: { def: ModuleDef; scale?: number; fillH?: number }) {
  const eqChip = def.type === 'equation';
  const base = previewSize(def);
  const size = { w: base.w, h: Math.max(base.h, fillH ?? 0) };
  const col = FAMILY_VAR[def.family];
  const chip = def.size === 'chip' || eqChip;
  const art = PREVIEW_ART[def.type];
  let body: ReactElement | null = art ? <Art kind={art} level={0.5} extra={20} /> : null;
  if (def.type === 'touch') body = <div className="pad" />;
  else if (def.type === 'switch') body = <span className="sw" />;
  else if (def.type === 'info') body = <div className="text-body pre">hello</div>;
  else if (def.type === 'setlanguage') body = <div className="lang-face"><b lang={getLang() === 'zh-Hant' ? 'zh-Hant' : 'zh-Hans'}>文A</b><span>EN · <span lang="zh-Hans">简</span> · <span lang="zh-Hant">繁</span></span></div>;
  else if (def.type === 'equation') body = <div className="text-body eq nes-face"><NesView row={EQ_PLACEHOLDER} size={13} /></div>;
  else if (def.type === 'text') body = <div className="text-body">{"Hello World"}</div>;
  else if (def.type === 'color') body = <i className="color-face" style={{ background: '#0a7aff' }} />;
  else if (def.type === 'projector') body = <i className="grad" />;
  else if (def.type === 'actor-fileconv') body = <ConverterFace route="IMG → PDF" name="photo.png" state="done" size={48210} />;
  else if (def.type === 'actor-unitconv') body = <QuantityFace math text="3.28084ft" sub="" hideSub />;
  else if (def.type === 'actor-numfmt') body = <QuantityFace math text="1.235e+3" sub="" hideSub />;
  else if (def.type === 'actor-baseconv') body = <QuantityFace text="FF" sub="" hideSub plain />;
  else if (def.type === 'engine-linalg') body = <div className="la-main"><NesView row={LA_PLACEHOLDER} size={12} /></div>;
  else if (def.type === 'engine-algebra') body = <div className="alg-ph" data-i18n-exempt="math"><span className="alg-ph-in"><NesView row={ALG_PLACEHOLDER_IN} size={12} /></span><span className="eng-res"><NesView row={ALG_PLACEHOLDER_OUT} size={12} /></span></div>;
  else if (def.type === 'matrix' || def.type === 'vector') body = <div className="text-body nes-obj"><NesView row={def.type === 'vector' ? VEC_PLACEHOLDER : LA_PLACEHOLDER} size={13} /></div>;
  else if (def.type === 'engine-calculus') body = <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="0,30 14,27 28,15 40,8 52,13 66,27 80,33 100,24" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" /><polyline points="0,36 18,32 36,22 52,20 68,22 86,12 100,4" fill="none" stroke="#e6c48a" strokeWidth="1.4" vectorEffect="non-scaling-stroke" /></svg>;
  else if (def.type === 'graph2d') body = <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="0,30 14,27 28,15 40,8 52,13 66,27 80,33 100,24" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
  else if (def.type === 'graph3d') body = <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none"><path d="M8 26 L34 12 L62 20 L90 8 M8 34 L34 22 L62 30 L90 18 M8 26 L8 34 M34 12 L34 22 M62 20 L62 30 M90 8 L90 18" fill="none" stroke="currentColor" strokeWidth="1.2" vectorEffect="non-scaling-stroke" strokeLinejoin="round" /></svg>;
  else if (def.type === 'meter') body = <svg className="art meter" viewBox="0 0 100 40" preserveAspectRatio="none"><polyline points="0,22 20,22 30,8 38,34 46,22 60,18 100,22" fill="none" stroke="currentColor" strokeWidth="1.4" vectorEffect="non-scaling-stroke" /></svg>;
  else if (def.type === 'map') body = <svg className="art" viewBox="0 0 100 70" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.2" opacity=".75"><path d="M6 14l30-6 28 8 30-6v46l-30 6-28-8-30 6zM36 8v46M64 16v46" /></g><path d="M50 40c-6-8-9-12-9-16a9 9 0 1 1 18 0c0 4-3 8-9 16z" fill="#fff" /><circle cx="50" cy="24" r="3.2" fill="#000" /></svg>;
  else if (def.type === 'globe') body = <svg className="art" viewBox="0 0 100 70" aria-hidden="true"><g fill="none" stroke="currentColor" strokeWidth="1.2"><circle cx="50" cy="35" r="30" /><ellipse cx="50" cy="35" rx="13" ry="30" opacity=".5" /><path d="M20 35h60M24 21h52M24 49h52" opacity=".5" /></g><circle cx="58" cy="28" r="3" fill="#fff" /></svg>;
  else if (def.type === 'image') body = <i className="grad dark" />;
  else if (def.type === 'motion') body = <div className="cross"><i /><b /></div>;
  else if (def.type === 'comment') body = <div className="text-body note">{tr("Note")}</div>;
  else if (def.type === 'clock') body = <div className="clock"><div className="clock-time">12:00</div><div className="clock-city">Tokyo</div></div>;
  else if (def.type === 'timer') body = <div className="tk"><div className="tk-time">05:00.000</div><div className="tk-state">{tr("Running")}</div></div>;
  else if (def.type === 'alarm') body = <div className="tk"><div className="tk-time long">07:30:00.000</div><div className="tk-state">{tr("Armed")}</div></div>;
  else if (def.type === 'stopwatch') body = <div className="tk"><div className="tk-time">01:23.400</div><div className="tk-state">{tr("Running")}</div></div>;
  else if (PROVIDER_BY_TYPE.has(def.type)) body = <ThirdPartyPreview video={PROVIDER_BY_TYPE.get(def.type)!.medium === 'video'} />;
  else if (FILE_KIND_BY_TYPE.has(def.type)) body = <FilePreview kind={FILE_KIND_BY_TYPE.get(def.type)!} />;
  else if (def.family === 'quantity') body = <QuantityFace math text={def.type === 'qty-time' ? localizeDuration(def.chip?.(defaultParams(def)) ?? '') : (def.chip?.(defaultParams(def)) ?? '')} sub="" />;
  else if (def.family === 'logic') body = <LogicPreview type={def.type} />;
  else if (def.type === 'vital') body = <svg className="art" viewBox="0 0 100 40"><circle cx="50" cy="20" r="8" fill="currentColor" /></svg>;
  return (
    <div className="pv-wrap" style={{ width: size.w * scale, height: size.h * scale }}>
      <div className={`node preview f-${def.family} ${chip ? 'chip' : ''} sz-${eqChip ? 'chip' : def.size}`} style={{ width: size.w, height: size.h, transform: `scale(${scale})`, ['--c' as string]: col } as React.CSSProperties}>
        {chip ? (
          <div className="chip-row"><span className="chip-glyph">{eqChip ? trFace('EQU') : textGlyph(def.glyph)}</span>{eqChip && <span className="chip-val chip-val-near"><NesView row={EQ_CHIP} size={12} /></span>}</div>
        ) : (
          <>
            <div className="node-title">{(def.type === 'vision' || def.type === 'hearing') && <span className="dot live" />}{PROVIDER_BY_TYPE.has(def.type) ? <span className="t brand"><BrandLogo id={PROVIDER_BY_TYPE.get(def.type)!.id} /></span> : <span className="t">{faceName(def) ?? def.name}</span>}{def.type === 'text' && <span className="md-logo"><MarkdownLogo /></span>}</div>
            <div className="node-body">{body}</div>
          </>
        )}
      </div>
    </div>
  );
}
