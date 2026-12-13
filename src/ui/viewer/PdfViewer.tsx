// Nicque's PDF viewer: pdf.js draws and parses, Nicque supplies everything else (toolbar, paging, zoom, search, states), so the
// browser's own PDF plugin is never involved and never a fallback.
//
// Only the pages near the viewport exist as DOM (core/viewer.ts pageWindow: the viewport plus one screen above and below), so a
// 1 000-page document costs the same as a 5-page one. Each page draws into an off-screen canvas first and is then copied over the old
// picture, so zooming never flashes white. Page canvases are capped at 16 megapixels (6 on touch screens), and the text layer on top
// scales with the same CSS variable as the page, which keeps selection aligned with the picture at every zoom.
//
// Lifecycle: the document, its worker, every render task and every text layer are released when the file changes or the viewer
// unmounts. PDFs are parsed with `isEvalSupported: false`, and nothing in a PDF is run (no scripting, no XFA, no links followed).
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useReducer, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { clamp, countMatches, fitScale, pageAt, pageOffsets, pageWindow, pdfProblem, sniffFormat, stepZoom } from '../../core/viewer';
import { fmtBytes } from '../../core/files';
import { tr } from '../../i18n';
import { createPdfWorker, pdfjs, type PDFDocumentProxy, type RenderTask, type TextLayer } from './pdfEngine';
import { NoticeBtn, VBtn, VSep, VSpacer, ViewerBar, ViewerNotice, useElementSize, useFullscreen, useGestureZoom } from './parts';
import { TextField } from '../glass/kit';

const GAP = 12, PAD = 12, MIN = 0.25, MAX = 6;

type Fail = { kind: 'empty' | 'notpdf' | 'password' | 'invalid' | 'missing' | 'other'; found?: string; detail?: string };

interface PageProps {
  doc: PDFDocumentProxy; n: number; w: number; h: number; left: number; top: number; scale: number; query: string;
  onSize: (n: number, w: number, h: number) => void;
}

const PdfPage = memo(function PdfPage({ doc, n, w, h, left, top, scale, query, onSize }: PageProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const layer = useRef<TextLayer | null>(null);
  const painted = useRef(false);
  const queryRef = useRef(query);
  queryRef.current = query;
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  const mark = useCallback(() => {
    const tl = layer.current;
    if (!tl) return;
    const q = queryRef.current.toLowerCase();
    tl.textDivs.forEach((d, i) => d.classList.toggle('vw-hit', !!q && (tl.textContentItemsStr[i] ?? '').toLowerCase().includes(q)));
  }, []);
  useEffect(mark, [query, mark]);

  useEffect(() => {
    let dead = false;
    let task: RenderTask | undefined;
    const off = document.createElement('canvas');
    // A change of scale re-renders after a short pause, so a pinch or a run of zoom clicks draws once, at the end.
    const t = window.setTimeout(async () => {
      try {
        const page = await doc.getPage(n);
        if (dead) return;
        const base = page.getViewport({ scale: 1 });
        onSize(n, base.width, base.height);
        const vp = page.getViewport({ scale });
        const budget = window.matchMedia?.('(pointer: coarse)').matches ? 6_000_000 : 16_000_000;
        const out = Math.max(0.25, Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(budget / Math.max(1, vp.width * vp.height))));
        off.width = Math.max(1, Math.floor(vp.width * out));
        off.height = Math.max(1, Math.floor(vp.height * out));
        const ctx = off.getContext('2d');
        if (!ctx) throw new Error('canvas unavailable');
        task = page.render({ canvasContext: ctx, viewport: vp, transform: out !== 1 ? [out, 0, 0, out, 0, 0] : undefined });
        await task.promise;
        if (dead) return;
        const cv = canvas.current;
        if (!cv) return;
        cv.width = off.width; cv.height = off.height;
        cv.getContext('2d')?.drawImage(off, 0, 0);
        off.width = off.height = 0;
        painted.current = true;
        setReady(true); setFailed(false);
        const el = box.current;
        if (el) {
          const content = await page.getTextContent();
          if (dead) return;
          layer.current?.cancel();
          el.replaceChildren();
          const tl = new pdfjs.TextLayer({ textContentSource: content, container: el, viewport: vp });
          layer.current = tl;
          await tl.render();
          if (!dead) mark();
        }
      } catch (e) {
        if (!dead && (e as { name?: string } | null)?.name !== 'RenderingCancelledException') setFailed(true);
      }
    }, painted.current ? 160 : 0);
    return () => { dead = true; window.clearTimeout(t); task?.cancel(); layer.current?.cancel(); off.width = off.height = 0; };
  }, [doc, n, scale, onSize, mark]);

  // Give the pixels back as soon as the page leaves the window (Safari holds on to canvas memory otherwise).
  useEffect(() => () => { const c = canvas.current; if (c) { c.width = 0; c.height = 0; } }, []);

  const style = { left, top, width: w, height: h, '--scale-factor': scale, '--total-scale-factor': scale } as CSSProperties;
  return (
    <div className={`vw-page${ready ? '' : ' loading'}${failed ? ' failed' : ''}`} style={style} data-page={n}>
      <canvas ref={canvas} aria-hidden="true" />
      <div ref={box} className="textLayer" />
      {failed && <span className="vw-page-err">{tr('Page {n} couldn’t be drawn.', { n })}</span>}
    </div>
  );
});

export default function PdfViewer({ blob, name, actions }: { blob: Blob; name: string; actions?: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const searchBox = useRef<HTMLInputElement>(null);
  const [attempt, setAttempt] = useState(0);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [fail, setFail] = useState<Fail | null>(null);
  const [first, setFirst] = useState<[number, number]>([612, 792]);
  const firstRef = useRef(first);
  const sizes = useRef(new Map<number, [number, number]>());
  const [ver, bump] = useReducer((x: number) => x + 1, 0);
  // `auto` is the opening view: the page fills the width, but never past 150 %, so a wide window does not open on a poster-sized page.
  const [fit, setFit] = useState<'auto' | 'width' | 'page' | null>('auto');
  const [custom, setCustom] = useState(1);
  const [fs, toggleFs] = useFullscreen(root);

  // ---- load -------------------------------------------------------------------------------------------------------------------
  useEffect(() => {
    let dead = false;
    let worker: Worker | undefined;
    let task: ReturnType<typeof pdfjs.getDocument> | undefined;
    setDoc(null); setFail(null);
    sizes.current = new Map();
    (async () => {
      if (blob.size === 0) return setFail({ kind: 'empty' });
      const head = new Uint8Array(await blob.slice(0, 1024).arrayBuffer());
      const sniffed = sniffFormat(head);
      if (sniffed?.kind !== 'pdf') return setFail({ kind: 'notpdf', found: sniffed?.format });
      const data = new Uint8Array(await blob.arrayBuffer());
      if (dead) return;
      worker = createPdfWorker();
      // A worker that cannot start never answers, so pdf.js would wait forever: say so instead.
      worker.onerror = () => { if (!dead) setFail({ kind: 'other', detail: tr('The PDF engine couldn’t start in this browser.') }); };
      task = pdfjs.getDocument({ data, worker: new pdfjs.PDFWorker({ port: worker as unknown as null }) /* typed null, accepts a Worker */, isEvalSupported: false, enableXfa: false });
      const d = await task.promise;
      if (dead) { void d.destroy(); return; }
      const p1 = await d.getPage(1);
      const vp = p1.getViewport({ scale: 1 });
      p1.cleanup();
      firstRef.current = [vp.width, vp.height];
      setFirst([vp.width, vp.height]);
      setDoc(d);
    })().catch((e: unknown) => {
      if (dead) return;
      const p = pdfProblem(e);
      setFail({ kind: p, detail: e instanceof Error ? e.message : undefined });
    });
    return () => { dead = true; void task?.destroy(); worker?.terminate(); };
  }, [blob, attempt]);

  // ---- geometry ---------------------------------------------------------------------------------------------------------------
  const view = useElementSize(scroller, !!doc && !fail);
  const numPages = doc?.numPages ?? 0;
  const measured = view.w > 0 && view.h > 0;
  const scale = clamp(measured ? (fit ? Math.min(fitScale(Math.max(80, view.w - 2 * PAD), Math.max(80, view.h - 2 * PAD), first[0], first[1], fit === 'page' ? 'page' : 'width'), fit === 'auto' ? 1.5 : MAX) : custom) : 1, MIN, MAX);
  const scaleRef = useRef(scale);
  scaleRef.current = scale;
  const heights = useMemo(() => Array.from({ length: numPages }, (_, i) => (sizes.current.get(i + 1) ?? first)[1] * scale), [numPages, first, scale, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const widths = useMemo(() => Array.from({ length: numPages }, (_, i) => (sizes.current.get(i + 1) ?? first)[0] * scale), [numPages, first, scale, ver]); // eslint-disable-line react-hooks/exhaustive-deps
  const offsets = useMemo(() => pageOffsets(heights, GAP, PAD), [heights]);
  const maxW = useMemo(() => widths.reduce((m, x) => Math.max(m, x), 0), [widths]);
  const contentW = Math.max(view.w, maxW + 2 * PAD);
  const total = offsets[numPages] ?? 0;

  const onSize = useCallback((n: number, w: number, h: number) => {
    if (sizes.current.has(n)) return;
    sizes.current.set(n, [w, h]);
    const f = firstRef.current;
    if (Math.abs(w - f[0]) > 0.5 || Math.abs(h - f[1]) > 0.5) bump();
  }, []);

  // Which pages exist, and which one the reader is on.
  const [win, setWin] = useState({ a: 0, b: 0, cur: 0 });
  const recalc = useCallback(() => {
    const s = scroller.current;
    if (!s) return;
    const [a, b] = pageWindow(offsets, heights, s.scrollTop, s.clientHeight, s.clientHeight);
    const cur = pageAt(offsets, heights, s.scrollTop + s.clientHeight * 0.3);
    setWin((w) => (w.a === a && w.b === b && w.cur === cur ? w : { a, b, cur }));
  }, [offsets, heights]);
  useLayoutEffect(recalc, [recalc, view.h]);
  const raf = useRef(0);
  const onScroll = () => { if (!raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; recalc(); }); };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  // Zooming keeps the point in the middle of the window where it was.
  const prev = useRef({ scale: 0, total: 0, w: 0 });
  useLayoutEffect(() => {
    const s = scroller.current, p = prev.current;
    if (s && p.scale > 0 && p.scale !== scale && p.total > 0 && total > 0) {
      s.scrollTop = (s.scrollTop + s.clientHeight / 2) * (total / p.total) - s.clientHeight / 2;
      s.scrollLeft = (s.scrollLeft + s.clientWidth / 2) * (contentW / p.w) - s.clientWidth / 2;
    }
    // Only a scale that was measured counts as “before”: the first fit must not scroll the document.
    prev.current = { scale: measured ? scale : 0, total, w: contentW };
  }, [scale, total, contentW, measured]);

  const goTo = useCallback((p: number) => {
    const n = clamp(Math.round(p), 1, Math.max(1, numPages));
    scroller.current?.scrollTo({ top: Math.max(0, (offsets[n - 1] ?? 0) - PAD / 2) });
  }, [numPages, offsets]);
  const goRef = useRef(goTo);
  goRef.current = goTo;

  // ---- zoom -------------------------------------------------------------------------------------------------------------------
  const zoomBy = (dir: 1 | -1) => { const z = stepZoom(scaleRef.current, dir, MIN, MAX); scaleRef.current = z; setFit(null); setCustom(z); };
  useGestureZoom(scroller, (f) => { const z = clamp(scaleRef.current * f, MIN, MAX); scaleRef.current = z; setFit(null); setCustom(z); }, false, !!doc && !fail);

  // ---- search -----------------------------------------------------------------------------------------------------------------
  const [searchOpen, setSearchOpen] = useState(false);
  const [q, setQ] = useState('');
  const [sq, setSq] = useState('');
  const [found, setFound] = useState<{ page: number; count: number }[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [cursor, setCursor] = useState(0);
  useEffect(() => { const t = window.setTimeout(() => setSq(q.trim()), 250); return () => window.clearTimeout(t); }, [q]);
  useEffect(() => {
    setFound([]); setCursor(0); setProgress(null);
    if (!doc || !sq) return;
    let dead = false;
    const list: { page: number; count: number }[] = [];
    (async () => {
      for (let p = 1; p <= doc.numPages && !dead; p++) {
        const page = await doc.getPage(p);
        const content = await page.getTextContent();
        const text = content.items.map((it) => ('str' in it ? it.str : '')).join(' ');
        page.cleanup();
        const c = countMatches(text, sq);
        if (c) list.push({ page: p, count: c });
        if (dead) return;
        if (list.length === 1 && c) goRef.current(p);
        if (p % 10 === 0 || p === doc.numPages || (c && list.length === 1)) { setFound([...list]); setProgress(p === doc.numPages ? null : p); }
      }
    })().catch(() => { if (!dead) setProgress(null); });
    return () => { dead = true; };
  }, [doc, sq]);
  const totalHits = found.reduce((a, f) => a + f.count, 0);
  const moveMatch = (d: 1 | -1) => {
    if (!totalHits) return;
    const next = (cursor + d + totalHits) % totalHits;
    let acc = 0;
    for (const f of found) { if (next < acc + f.count) { goTo(f.page); break; } acc += f.count; }
    setCursor(next);
  };
  const openSearch = () => { setSearchOpen(true); requestAnimationFrame(() => searchBox.current?.focus()); };

  const [editing, setEditing] = useState<string | null>(null);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.key.toLowerCase() === 'f') { e.preventDefault(); openSearch(); return; }
    if (mod || e.altKey || (e.target as HTMLElement).tagName === 'INPUT') return;
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomBy(1); }
    else if (e.key === '-') { e.preventDefault(); zoomBy(-1); }
    else if (e.key === '0') { e.preventDefault(); setFit('auto'); }
  };

  // ---- states -----------------------------------------------------------------------------------------------------------------
  if (fail) {
    const retry = fail.kind === 'other' || fail.kind === 'missing' ? <NoticeBtn label={tr('Try again')} icon="redo" onClick={() => setAttempt((a) => a + 1)} /> : null;
    const copy: Record<Fail['kind'], [string, string]> = {
      empty: [tr('This file is empty'), tr('It has no content to show.')],
      notpdf: [tr('This isn’t a PDF'), fail.found ? tr('The file’s content is {format}, not a PDF, so the extension is misleading.', { format: fail.found }) : tr('The file has no PDF header. It may be damaged, or a different format with a .PDF name.')],
      invalid: [tr('This PDF can’t be read'), tr('The file is damaged or incomplete ({size}). Download it to try another reader.', { size: fmtBytes(blob.size) })],
      password: [tr('This PDF is password-protected'), tr('Nicque can’t open protected documents. Remove the password in another reader, then add the file again.')],
      missing: [tr('This PDF couldn’t be loaded'), tr('The file’s bytes weren’t available to the viewer.')],
      other: [tr('This PDF couldn’t be displayed'), fail.detail ?? tr('The PDF engine stopped with an error.')],
    };
    return <div className="vw vw-pdf"><ViewerNotice tone="error" title={copy[fail.kind][0]} actions={<>{retry}{actions}</>}>{copy[fail.kind][1]}</ViewerNotice></div>;
  }
  if (!doc) return <div className="vw vw-pdf"><ViewerNotice tone="loading" title={tr('Opening PDF…')}>{name}</ViewerNotice></div>;

  const pages: ReactNode[] = [];
  if (measured) {
    for (let i = win.a; i < Math.min(win.b, numPages); i++) {
      pages.push(<PdfPage key={i} doc={doc} n={i + 1} w={widths[i]} h={heights[i]} left={(contentW - widths[i]) / 2} top={offsets[i]} scale={scale} query={sq} onSize={onSize} />);
    }
  }
  const pageValue = editing ?? String(win.cur + 1);
  const commitPage = () => { const n = parseInt(editing ?? '', 10); if (Number.isFinite(n)) goTo(n); setEditing(null); };

  return (
    <div ref={root} className={`vw vw-pdf${fs ? ' fs' : ''}`} role="group" aria-label={tr('PDF viewer')} onKeyDown={onKeyDown}>
      <ViewerBar label={tr('PDF tools')}>
        <VBtn icon="prev" label={tr('Previous page')} disabled={win.cur <= 0} onClick={() => goTo(win.cur)} />
        <TextField
          className="vw-page-in mono w-16 shrink-0" inputMode="numeric" aria-label={tr('Page')} value={pageValue}
          onFocus={(e) => e.currentTarget.select()} onChange={(e) => setEditing(e.target.value.replace(/\D/g, ''))} onBlur={commitPage}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }}
        />
        <span className="vw-total mono">{tr('/ {n}', { n: numPages })}</span>
        <VBtn icon="next" label={tr('Next page')} disabled={win.cur >= numPages - 1} onClick={() => goTo(win.cur + 2)} />
        <VSep />
        <VBtn icon="minus" label={tr('Zoom out')} disabled={scale <= MIN} onClick={() => zoomBy(-1)} />
        <span className="vw-readout mono vw-opt" aria-live="polite">{Math.round(scale * 100)}%</span>
        <VBtn icon="plus" label={tr('Zoom in')} disabled={scale >= MAX} onClick={() => zoomBy(1)} />
        <VBtn icon="fitWidth" label={tr('Fit width')} pressed={fit === 'width'} onClick={() => setFit('width')} />
        <VBtn icon="fitPage" label={tr('Fit page')} pressed={fit === 'page'} narrow="hide" onClick={() => setFit('page')} />
        <VSpacer />
        <VBtn icon="search" label={tr('Find in document')} pressed={searchOpen} onClick={() => (searchOpen ? setSearchOpen(false) : openSearch())} />
        <VBtn icon="expand" label={tr('Toggle full screen')} pressed={fs} narrow="hide" onClick={toggleFs} />
      </ViewerBar>
      {searchOpen && (
        <div className="vw-bar vw-find" role="search">
          <TextField
            ref={searchBox} className="vw-field vw-find-in" type="search" value={q} placeholder={tr('Find in document')} aria-label={tr('Find in document')} spellCheck={false}
            onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); moveMatch(e.shiftKey ? -1 : 1); } }}
          />
          <span className="vw-readout mono" role="status" aria-live="polite">
            {!sq ? '' : progress !== null ? tr('Searching… {done} of {n}', { done: progress, n: numPages }) : totalHits ? tr('{i} of {n}', { i: cursor + 1, n: totalHits }) : tr('No matches')}
          </span>
          <VBtn icon="prev" flip label={tr('Previous match')} disabled={!totalHits} onClick={() => moveMatch(-1)} />
          <VBtn icon="next" flip label={tr('Next match')} disabled={!totalHits} onClick={() => moveMatch(1)} />
          <VBtn icon="close" label={tr('Close search')} onClick={() => setSearchOpen(false)} />
        </div>
      )}
      <div ref={scroller} className="vw-scroll" tabIndex={0} aria-label={name} onScroll={onScroll}>
        <div className="vw-col" style={{ width: contentW, height: total }}>{pages}</div>
      </div>
    </div>
  );
}
