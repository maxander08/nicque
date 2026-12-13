// Display views made for one kind of file each, so a file is shown the way people use it rather than as raw text:
//   SheetStage    a spreadsheet as a grid: column letters, row numbers, sort, filter, a header row you can switch off, and the figures of a column
//   SlidesStage   a presentation as slides: a rail of thumbnails, the slide on a 16:9 stage, previous / next
//   ReaderStage   a document, markdown or text file as a page you read, with a size control and a reading time
//   StringsStage  the readable words inside a binary file (an old .DOC or .XLS, an .ACCDB, a program)
// The controls are the app's own (controls.tsx).
import { Fragment, useDeferredValue, useEffect, useMemo, useState, type ReactNode } from 'react';
import { fmtBytes } from '../core/files';
import { extractStrings } from '../core/inspect';
import { fmtNum } from '../core/util';
import { tr } from '../i18n';
import { Checkbox, Select, Slider, TextField, Button, Pressable } from './glass/kit';
import { Icon } from './icons';
import './filestages.css';

const num = (n: number) => n.toLocaleString('en-US');
const isNum = (s: string) => s.trim() !== '' && Number.isFinite(Number(s.replace(/[, ]/g, '')));
const toNum = (s: string) => Number(s.replace(/[, ]/g, ''));
const letters = (c: number) => { let s = ''; let n = c + 1; while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); } return s; };

// ---- spreadsheet ------------------------------------------------------------------------------------------------------------------------------

export function SheetStage({ rows, note }: { rows: string[][]; note?: string }) {
  const [header, setHeader] = useState(true);
  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  const [sort, setSort] = useState<{ c: number; dir: 1 | -1 } | null>(null);
  const [sel, setSel] = useState<number | null>(null);
  const width = Math.min(60, Math.max(1, ...rows.map((r) => r.length)));
  const head = header ? rows[0] : null;
  const body = useMemo(() => (header ? rows.slice(1) : rows), [rows, header]);
  const numeric = useMemo(() => Array.from({ length: width }, (_, c) => { const cells = body.slice(0, 500).map((r) => r[c] ?? '').filter((s) => s.trim() !== ''); return cells.length > 0 && cells.filter(isNum).length / cells.length >= 0.8; }), [body, width]);
  const order = useMemo(() => {
    const ql = dq.trim().toLowerCase();
    let ix = body.map((_, i) => i);
    if (ql) ix = ix.filter((i) => body[i].some((c) => c.toLowerCase().includes(ql)));
    if (sort) {
      const { c, dir } = sort;
      ix = [...ix].sort((a, b) => {
        const x = body[a][c] ?? '', y = body[b][c] ?? '';
        return (numeric[c] && isNum(x) && isNum(y) ? toNum(x) - toNum(y) : x.localeCompare(y, undefined, { numeric: true })) * dir;
      });
    }
    return ix;
  }, [body, dq, sort, numeric]);
  const shown = order.slice(0, 1000);
  const stats = useMemo(() => {
    if (sel === null) return null;
    const cells = body.map((r) => r[sel] ?? '').filter((s) => s.trim() !== '');
    if (numeric[sel]) {
      const v = cells.filter(isNum).map(toNum);
      const sum = v.reduce((a, b) => a + b, 0);
      return [[tr('Count'), num(v.length)], [tr('Sum'), fmtNum(sum, 8)], [tr('Average'), fmtNum(sum / Math.max(1, v.length), 6)], [tr('Lowest'), fmtNum(Math.min(...v), 8)], [tr('Highest'), fmtNum(Math.max(...v), 8)]];
    }
    return [[tr('Filled'), num(cells.length)], [tr('Different values'), num(new Set(cells).size)]];
  }, [sel, body, numeric]);
  const cycle = (c: number) => setSort(!sort || sort.c !== c ? { c, dir: 1 } : sort.dir === 1 ? { c, dir: -1 } : null);
  return (
    <div className="pw-col">
      <div className="pw-bar">
        <span className="pw-meta">{tr('{r} rows · {c} columns', { r: num(body.length), c: width })}{dq.trim() ? ` · ${tr('{n} match', { n: num(order.length) })}` : ''}</span>
        <span className="pw-spacer" />
        <TextField className="sh-search" type="search" value={q} placeholder={tr('Filter rows')} aria-label={tr('Filter rows')} onChange={(e) => setQ(e.target.value)} />
        <Checkbox checked={header} onChange={(v) => { setHeader(v); setSort(null); setSel(null); }}>{tr('First row is a header')}</Checkbox>
      </div>
      {note && <p className="callout info"><Icon name="alert" size={14} />{tr(note)}</p>}
      {order.length > shown.length && <p className="callout info"><Icon name="alert" size={14} />{tr('Only the first 1 000 rows are shown. The Text tab has all of them.')}</p>}
      {stats && <ul className="sh-stats" aria-label={tr('Column {c}', { c: letters(sel!) })}><li className="sh-col">{tr('Column {c}', { c: letters(sel!) })}{head?.[sel!] ? ` · ${head[sel!]}` : ''}</li>{stats.map(([k, v]) => <li key={k}><span>{k}</span> <b>{v}</b></li>)}</ul>}
      <div className="pw-scroll sh-wrap" tabIndex={0} aria-label={tr('Spreadsheet')}>
        <table className="sh">
          <thead>
            <tr>
              <th className="sh-corner" aria-hidden="true" />
              {Array.from({ length: width }, (_, c) => (
                <th key={c} scope="col" aria-sort={sort?.c === c ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined} className={`${sel === c ? 'on' : ''} ${numeric[c] ? 'n' : ''}`}>
                  <Pressable type="button" onClick={() => { setSel(sel === c ? null : c); cycle(c); }} title={tr('Sort and show figures')}>
                    <i>{letters(c)}</i><span>{head?.[c] ?? ''}</span>
                    {sort?.c === c && <em aria-hidden="true">{sort.dir === 1 ? '↑' : '↓'}</em>}
                  </Pressable>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((i) => (
              <tr key={i}>
                <th scope="row">{i + 1 + (header ? 1 : 0)}</th>
                {Array.from({ length: width }, (_, c) => <td key={c} className={`${numeric[c] ? 'n' : ''} ${sel === c ? 'on' : ''}`} title={body[i][c] ?? ''}>{body[i][c] ?? ''}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ---- presentation -----------------------------------------------------------------------------------------------------------------------------

interface Slide { title: string; lines: string[] }
function parseSlides(text: string): Slide[] {
  return text.split(/^Slide \d+\n?/m).slice(1).map((b) => {
    const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
    return { title: lines[0] ?? '', lines: lines.slice(1) };
  });
}

export function SlidesStage({ text }: { text: string }) {
  const slides = useMemo(() => parseSlides(text), [text]);
  const [at, setAt] = useState(0);
  useEffect(() => setAt(0), [text]);
  const go = (n: number) => setAt(Math.min(slides.length - 1, Math.max(0, n)));
  if (!slides.length) return <p className="muted pad12">{tr('(empty)')}</p>;
  const s = slides[at];
  return (
    <div className="pw-col sl" onKeyDown={(e) => { if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(at + 1); } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(at - 1); } else if (e.key === 'Home') go(0); else if (e.key === 'End') go(slides.length - 1); }}>
      <div className="pw-bar">
        <span className="pw-meta">{tr('{n} slides', { n: slides.length })}</span>
        <span className="pw-spacer" />
        <Button type="button" size="sm" disabled={at <= 0} onClick={() => go(at - 1)}>{tr('Previous')}</Button>
        <span className="pw-meta" aria-live="polite">{at + 1} / {slides.length}</span>
        <Button type="button" size="sm" disabled={at >= slides.length - 1} onClick={() => go(at + 1)}>{tr('Next')}</Button>
      </div>
      <div className="sl-body">
        <ol className="sl-rail" aria-label={tr('Slide list')}>
          {slides.map((x, i) => (
            <li key={i}><Pressable type="button" className={i === at ? 'on' : ''} aria-current={i === at} onClick={() => setAt(i)}><b>{i + 1}</b><span>{x.title || tr('(empty)')}</span></Pressable></li>
          ))}
        </ol>
        <div className="sl-stage" tabIndex={0} aria-label={tr('Slide {n}', { n: at + 1 })}>
          <div className="sl-slide">
            <h3>{s.title || tr('(empty)')}</h3>
            {s.lines.length > 0 && <ul>{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---- document, markdown and plain text -------------------------------------------------------------------------------------------------------

function inline(src: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /(`[^`]+`)|(\*\*[^*]+\*\*|__[^_]+__)|(\*[^*\s][^*]*\*|_[^_\s][^_]*_)|(~~[^~]+~~)|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
  let last = 0, m: RegExpExecArray | null, k = 0;
  while ((m = re.exec(src))) {
    if (m.index > last) out.push(src.slice(last, m.index));
    if (m[1]) out.push(<code key={k++}>{m[1].slice(1, -1)}</code>);
    else if (m[2]) out.push(<strong key={k++}>{m[2].slice(2, -2)}</strong>);
    else if (m[3]) out.push(<em key={k++}>{m[3].slice(1, -1)}</em>);
    else if (m[4]) out.push(<del key={k++}>{m[4].slice(2, -2)}</del>);
    else out.push(<a key={k++} href={m[6]} target="_blank" rel="noopener noreferrer">{m[5]}</a>);
    last = m.index + m[0].length;
  }
  if (last < src.length) out.push(src.slice(last));
  return out;
}

function markdown(src: string): ReactNode[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: ReactNode[] = [];
  let i = 0, k = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^\s*$/.test(l)) { i++; continue; }
    const fence = /^```(.*)$/.exec(l);
    if (fence) { const buf: string[] = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(<pre key={k++}><code>{buf.join('\n')}</code></pre>); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(l);
    if (h) { const T = `h${h[1].length}` as 'h1'; out.push(<T key={k++}>{inline(h[2])}</T>); i++; continue; }
    if (/^\s*([-*_])\s*\1\s*\1[\s\-*_]*$/.test(l)) { out.push(<hr key={k++} />); i++; continue; }
    if (/^>\s?/.test(l)) { const buf: string[] = []; while (i < lines.length && /^>\s?/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, '')); out.push(<blockquote key={k++}>{inline(buf.join(' '))}</blockquote>); continue; }
    const li = /^\s*([-*+]|\d+[.)])\s+/.exec(l);
    if (li) {
      const ordered = /\d/.test(li[1]);
      const items: string[] = [];
      while (i < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[i])) items.push(lines[i++].replace(/^\s*([-*+]|\d+[.)])\s+/, ''));
      const L = ordered ? 'ol' : 'ul';
      out.push(<L key={k++}>{items.map((t, j) => <li key={j}>{inline(t)}</li>)}</L>);
      continue;
    }
    const buf: string[] = [];
    while (i < lines.length && !/^\s*$/.test(lines[i]) && !/^(#{1,6}\s|```|>\s?|\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) buf.push(lines[i++]);
    out.push(<p key={k++}>{inline(buf.join(' '))}</p>);
  }
  return out;
}

export function ReaderStage({ text, format }: { text: string; format: 'paper' | 'markdown' | 'plain' }) {
  const [size, setSize] = useState(16);
  const words = useMemo(() => (text.match(/\S+/gu) ?? []).length, [text]);
  const body = useMemo(() => {
    if (format === 'markdown') return markdown(text);
    return text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((p) => p.trim()).map((p, i) => <p key={i}>{p.split('\n').map((l, j) => <Fragment key={j}>{j > 0 && <br />}{l}</Fragment>)}</p>);
  }, [text, format]);
  const mins = Math.max(1, Math.round(words / 220));
  return (
    <div className="pw-col">
      <div className="pw-bar">
        <span className="pw-meta">{tr('{n} words', { n: num(words) })} · {tr('about {n} min to read', { n: mins })}</span>
        <span className="pw-spacer" />
        <label className="fs-ctl">{tr('Text size')}<Slider min={12} max={28} value={size} label={tr('Text size')} valueText={`${size} px`} onChange={setSize} /><span className="pw-meta fs-num">{size} px</span></label>
      </div>
      <div className="rd-wrap" tabIndex={0} aria-label={tr('Document')}>
        <article className={`rd ${format}`} style={{ fontSize: size }}>{body.length ? body : <p className="muted">{tr('(empty)')}</p>}</article>
      </div>
    </div>
  );
}

// ---- readable strings in binary files ----------------------------------------------------------------------------------------------------------

export function StringsStage({ blob }: { blob: Blob }) {
  const [min, setMin] = useState('5');
  const [q, setQ] = useState('');
  const [data, setData] = useState<Uint8Array | null>(null);
  useEffect(() => {
    let alive = true;
    setData(null);
    void blob.slice(0, 16 * 1024 * 1024).arrayBuffer().then((b) => alive && setData(new Uint8Array(b))).catch(() => alive && setData(new Uint8Array(0)));
    return () => { alive = false; };
  }, [blob]);
  const found = useMemo(() => (data ? extractStrings(data, Number(min)) : null), [data, min]);
  const ql = q.trim().toLowerCase();
  const items = useMemo(() => (found ? found.items.filter((s) => !ql || s.text.toLowerCase().includes(ql)) : []), [found, ql]);
  return (
    <div className="pw-col">
      <div className="pw-bar">
        <span className="pw-meta">{found ? tr('{n} strings', { n: num(items.length) }) : tr('Reading…')} · {fmtBytes(blob.size)}</span>
        <span className="pw-spacer" />
        <TextField className="sh-search" type="search" value={q} placeholder={tr('Filter strings')} aria-label={tr('Filter strings')} onChange={(e) => setQ(e.target.value)} />
        <label className="fs-ctl">{tr('Shortest')}
          <Select label={tr('Shortest')} value={min} onChange={setMin} options={['4', '5', '8', '12'].map((v) => ({ value: v, label: tr('{n} characters', { n: v }) }))} />
        </label>
      </div>
      {found?.more && <p className="callout info"><Icon name="alert" size={14} />{tr('Only the first strings are listed.')}</p>}
      <div className="pw-scroll hex" tabIndex={0} aria-label={tr('Strings')}>
        {found === null ? <p className="muted pad12">{tr('Reading…')}</p>
          : items.length === 0 ? <p className="muted pad12">{tr('No readable text was found.')}</p>
          : <table className="hex-table"><tbody>{items.slice(0, 3000).map((s) => <tr key={s.offset}><th scope="row">{s.offset.toString(16).padStart(8, '0')}</th><td className="st-text">{s.text}</td></tr>)}</tbody></table>}
      </div>
    </div>
  );
}
