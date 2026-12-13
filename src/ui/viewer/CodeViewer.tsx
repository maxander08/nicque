// Source files and structured text: line numbers, colour for the languages in core/viewer.ts, "go to line", copy. Everything is drawn
// as React text nodes: nothing from the file is ever injected as HTML, so markup in an .html file is shown as source, not run.
//
// A file of up to 2 000 lines is rendered whole, which keeps native selection and the browser's own Ctrl+F. Longer files are windowed
// (only the lines on screen exist), because a million-character file as DOM would stall the tab; there, “Copy” copies the whole file
// where selecting would only reach the lines that exist.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { HIGHLIGHT_MAX_CHARS, LineHighlighter, langName, langOfExt, type Tok } from '../../core/viewer';
import { tr } from '../../i18n';
import { Icon } from '../icons';
import { VSpacer, ViewerBar, useElementSize } from './parts';
import { TextField, Button } from '../glass/kit';

const ROW = 20, WINDOW_FROM = 2000, OVERSCAN = 24;

function Row({ n, toks, plain, digits }: { n: number; toks: Tok[] | null; plain: string; digits: number }) {
  return (
    <div className="vw-line" data-line={n}>
      <span className="vw-ln" style={{ width: `${digits + 1}ch` }} aria-hidden="true">{n}</span>
      <span className="vw-src">{toks ? toks.map((t, i) => (t.t === 'plain' ? t.v : <span key={i} className={`tk-${t.t}`}>{t.v}</span>)) : plain}</span>
    </div>
  );
}

export default function CodeViewer({ text, name, ext, cut, label, onCopy }: { text: string; name: string; ext: string; cut?: boolean; label?: string; onCopy: (t: string) => void }) {
  const scroller = useRef<HTMLDivElement>(null);
  const lines = useMemo(() => (text === '' ? [] : text.split(/\r\n|\r|\n/)), [text]);
  const size = useElementSize(scroller, lines.length > 0);
  const lang = ext && text.length <= HIGHLIGHT_MAX_CHARS ? langOfExt(ext) : null;
  const hl = useMemo(() => (lang ? new LineHighlighter(lines, lang) : null), [lines, lang]);
  const virtual = lines.length > WINDOW_FROM;
  const digits = String(Math.max(1, lines.length)).length;
  const maxLen = useMemo(() => lines.reduce((m, l) => Math.max(m, l.length), 0), [lines]);

  const [range, setRange] = useState<[number, number]>([0, Math.min(lines.length, 80)]);
  const recalc = useCallback(() => {
    const s = scroller.current;
    if (!s || !virtual) return;
    const a = Math.max(0, Math.floor(s.scrollTop / ROW) - OVERSCAN);
    const b = Math.min(lines.length, Math.ceil((s.scrollTop + s.clientHeight) / ROW) + OVERSCAN);
    setRange((r) => (r[0] === a && r[1] === b ? r : [a, b]));
  }, [virtual, lines.length]);
  useEffect(recalc, [recalc, size.h]);
  const raf = useRef(0);
  const onScroll = () => { if (virtual && !raf.current) raf.current = requestAnimationFrame(() => { raf.current = 0; recalc(); }); };
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  useEffect(() => { scroller.current?.scrollTo({ top: 0, left: 0 }); }, [text]);

  const [jump, setJump] = useState('');
  const goto = () => {
    const n = parseInt(jump, 10);
    if (Number.isFinite(n) && n >= 1) scroller.current?.scrollTo({ top: Math.min(n, lines.length) * ROW - ROW * 3 });
  };

  const [a, b] = virtual ? range : [0, lines.length];
  const rows = [];
  for (let i = a; i < b; i++) rows.push(<Row key={i} n={i + 1} toks={hl ? hl.tokens(i) : null} plain={lines[i]} digits={digits} />);

  return (
    <div className="vw vw-code-view" role="group" aria-label={tr('Source viewer')}>
      <ViewerBar label={tr('Text tools')}>
        <span className="vw-meta">{label ?? (lang ? langName(lang) : tr('Plain text'))}</span>
        <span className="vw-meta mono vw-opt">{tr('{l} lines · {n} characters', { l: lines.length.toLocaleString('en-US'), n: text.length.toLocaleString('en-US') })}</span>
        <VSpacer />
        <label className="vw-goto">
          <span className="vw-opt">{tr('Line')}</span>
          <TextField className="mono w-16 shrink-0" inputMode="numeric" aria-label={tr('Go to line')} placeholder={tr('Line')} value={jump}
            onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => { if (e.key === 'Enter') goto(); }} />
        </label>
        <Button type="button" size="sm" onClick={() => onCopy(text)}><Icon name="copy" size={13} />{tr('Copy')}</Button>
      </ViewerBar>
      {cut && <p className="callout warn vw-note"><Icon name="alert" size={14} />{tr('This file is longer than the viewer can hold, so only the first part is shown.')}</p>}
      {text.length > HIGHLIGHT_MAX_CHARS && !!langOfExt(ext) && <p className="callout info vw-note"><Icon name="alert" size={14} />{tr('Colouring is off for very large files.')}</p>}
      {!lines.length && <div className="vw-empty">{tr('(empty)')}</div>}
      {lines.length > 0 && (
        <div ref={scroller} className="vw-scroll vw-code mono" tabIndex={0} aria-label={name} onScroll={onScroll}>
          <div className="vw-lines" style={virtual ? { height: lines.length * ROW, minWidth: `calc(${Math.min(maxLen, 4000)}ch + ${digits + 3}ch)` } : { minWidth: `calc(${Math.min(maxLen, 4000)}ch + ${digits + 3}ch)` }}>
            <div className="vw-win" style={virtual ? { transform: `translateY(${a * ROW}px)` } : undefined}>{rows}</div>
          </div>
        </div>
      )}
    </div>
  );
}
