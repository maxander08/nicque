// Markdown for the Text Display node (and only there). The text is parsed into a small tree and drawn as React elements:
// nothing is ever injected as HTML, so raw HTML or scripts in the text are shown as plain text and cannot run. Links are limited to
// http, https and mailto. Inline mathematics ($…$, LaTeX) goes through NES, so every math glyph is the Mono font.
import { Fragment, type ReactNode } from 'react';
import { fromLatex } from '../nes/convert';
import { NesView } from '../nes/NesUI';

export type Inline =
  | { k: 'text'; v: string } | { k: 'b' | 'i' | 's'; c: Inline[] } | { k: 'code'; v: string }
  | { k: 'a'; href: string; c: Inline[] } | { k: 'math'; v: string } | { k: 'br' };
export type Block =
  | { k: 'h'; level: number; c: Inline[] } | { k: 'p'; c: Inline[] } | { k: 'hr' } | { k: 'code'; lang: string; v: string }
  | { k: 'quote'; c: Block[] } | { k: 'list'; ordered: boolean; items: Block[][] } | { k: 'table'; head: Inline[][]; rows: Inline[][][] };

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let buf = '';
  const flush = () => { if (buf) { out.push({ k: 'text', v: buf }); buf = ''; } };
  let i = 0;
  while (i < src.length) {
    const ch = src[i], rest = src.slice(i);
    if (ch === '\\' && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!$|~>]/.test(src[i + 1])) { buf += src[i + 1]; i += 2; continue; }
    if (ch === '`') { const m = /^(`+)([\s\S]*?[^`])\1(?!`)/.exec(rest); if (m) { flush(); out.push({ k: 'code', v: m[2].trim() }); i += m[0].length; continue; } }
    if (ch === '$') { const m = /^\$([^$\n]+?)\$/.exec(rest); if (m && !/^\s|\s$/.test(m[1])) { flush(); out.push({ k: 'math', v: m[1] }); i += m[0].length; continue; } }
    if (ch === '!' && rest[1] === '[') { const m = /^!\[([^\]]*)\]\(([^)\s]+)[^)]*\)/.exec(rest); if (m) { flush(); out.push({ k: 'text', v: m[1] || '' }); i += m[0].length; continue; } }
    if (ch === '[') {
      const m = /^\[([^\]]+)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/.exec(rest);
      if (m) { flush(); out.push(SAFE_URL.test(m[2]) ? { k: 'a', href: m[2], c: parseInline(m[1]) } : { k: 'text', v: m[1] }); i += m[0].length; continue; }
    }
    const strong = /^(\*\*|__)(?=\S)([\s\S]*?\S)\1/.exec(rest);
    if (strong) { flush(); out.push({ k: 'b', c: parseInline(strong[2]) }); i += strong[0].length; continue; }
    const strike = /^~~(?=\S)([\s\S]*?\S)~~/.exec(rest);
    if (strike) { flush(); out.push({ k: 's', c: parseInline(strike[1]) }); i += strike[0].length; continue; }
    const em = /^(\*|_)(?=[^\s*_])([\s\S]*?[^\s*_])\1(?![\w*])/.exec(rest);
    if (em && (ch === '*' || i === 0 || /\W/.test(src[i - 1]))) { flush(); out.push({ k: 'i', c: parseInline(em[2]) }); i += em[0].length; continue; }
    if (ch === ' ' && /^ {2,}\n/.test(rest)) { flush(); out.push({ k: 'br' }); i += rest.indexOf('\n') + 1; continue; }
    buf += ch; i++;
  }
  flush();
  return out;
}

const isRule = (l: string) => /^ {0,3}([-*_])( ?\1){2,}\s*$/.test(l);
const isFence = (l: string) => /^ {0,3}(```|~~~)/.test(l);
const isBullet = (l: string) => /^ {0,3}[-*+]\s+/.test(l);
const isOrdered = (l: string) => /^ {0,3}\d+[.)]\s+/.test(l);
const splitRow = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isTableSep = (l: string) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(l) && l.includes('-');

export function parseMarkdown(src: string, depth = 0): Block[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (l.trim() === '') { i++; continue; }
    const fence = /^ {0,3}(```|~~~)\s*([\w-]*)/.exec(l);
    if (fence) {
      const body: string[] = []; i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence[1])) body.push(lines[i++]);
      i++; out.push({ k: 'code', lang: fence[2], v: body.join('\n') }); continue;
    }
    const h = /^ {0,3}(#{1,6})\s+(.*?)\s*#*\s*$/.exec(l);
    if (h) { out.push({ k: 'h', level: h[1].length, c: parseInline(h[2]) }); i++; continue; }
    if (isRule(l)) { out.push({ k: 'hr' }); i++; continue; }
    if (/^ {0,3}>/.test(l) && depth < 6) {
      const body: string[] = [];
      while (i < lines.length && /^ {0,3}>/.test(lines[i])) body.push(lines[i++].replace(/^ {0,3}> ?/, ''));
      out.push({ k: 'quote', c: parseMarkdown(body.join('\n'), depth + 1) }); continue;
    }
    if (l.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(l).map(parseInline); i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') rows.push(splitRow(lines[i++]).map(parseInline));
      out.push({ k: 'table', head, rows }); continue;
    }
    if ((isBullet(l) || isOrdered(l)) && depth < 6) {
      const ordered = isOrdered(l);
      const items: Block[][] = [];
      while (i < lines.length && (ordered ? isOrdered(lines[i]) : isBullet(lines[i]) && !isRule(lines[i]))) {
        const first = lines[i].replace(/^ {0,3}(?:[-*+]|\d+[.)])\s+/, '');
        const body = [first]; i++;
        while (i < lines.length && lines[i].trim() !== '' && /^( {2,}|\t)/.test(lines[i])) body.push(lines[i++].replace(/^( {2,4}|\t)/, ''));
        items.push(parseMarkdown(body.join('\n'), depth + 1));
      }
      out.push({ k: 'list', ordered, items }); continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && !isFence(lines[i]) && !/^ {0,3}#{1,6}\s/.test(lines[i]) && !isRule(lines[i]) && !/^ {0,3}>/.test(lines[i]) && !isBullet(lines[i]) && !isOrdered(lines[i])) para.push(lines[i++]);
    if (para.length === 0) { para.push(lines[i++]); }
    out.push({ k: 'p', c: parseInline(para.join('\n').replace(/\n/g, ' ')) });
  }
  return out;
}

/** Does this text use Markdown syntax? Plain text keeps the Text Display's original behaviour. */
export function looksLikeMarkdown(s: string): boolean {
  return /(^|\n) {0,3}(#{1,6}\s|>\s?|[-*+]\s+\S|\d+[.)]\s+\S|```|~~~|([-*_])( ?\3){2,}\s*$)|\*\*\S[^*]*\*\*|__\S[^_]*__|(^|[\s(])\*[^\s*][^*]*\*|`[^`\n]+`|\[[^\]\n]+\]\(https?:\/\/[^)\s]+\)|~~\S[^~]*~~|\$[^$\n\s][^$\n]*\$|(^|\n)\s*\|.+\|\s*\n\s*\|?\s*:?-{2,}/.test(s);
}

const inline = (nodes: Inline[]): ReactNode => nodes.map((n, i) => {
  switch (n.k) {
    case 'text': return <Fragment key={i}>{n.v}</Fragment>;
    case 'b': return <strong key={i}>{inline(n.c)}</strong>;
    case 'i': return <em key={i}>{inline(n.c)}</em>;
    case 's': return <s key={i}>{inline(n.c)}</s>;
    case 'code': return <code key={i}>{n.v}</code>;
    case 'a': return <a key={i} href={n.href} target="_blank" rel="noopener noreferrer nofollow" data-interactive>{inline(n.c)}</a>;
    case 'br': return <br key={i} />;
    case 'math': return <span key={i} className="md-math"><NesView row={fromLatex(n.v).row} size={13} label={n.v} /></span>;
  }
});
const blocks = (bs: Block[]): ReactNode => bs.map((b, i) => {
  switch (b.k) {
    case 'h': { const H = (`h${Math.min(6, b.level)}`) as 'h1'; return <H key={i}>{inline(b.c)}</H>; }
    case 'p': return <p key={i}>{inline(b.c)}</p>;
    case 'hr': return <hr key={i} />;
    case 'code': return <pre key={i}><code>{b.v}</code></pre>;
    case 'quote': return <blockquote key={i}>{blocks(b.c)}</blockquote>;
    case 'list': { const L = b.ordered ? 'ol' : 'ul'; return <L key={i}>{b.items.map((it, j) => <li key={j}>{blocks(it)}</li>)}</L>; }
    case 'table': return <table key={i}><thead><tr>{b.head.map((c, j) => <th key={j}>{inline(c)}</th>)}</tr></thead><tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{inline(c)}</td>)}</tr>)}</tbody></table>;
  }
});

export function Markdown({ source }: { source: string }) {
  return <div className="md">{blocks(parseMarkdown(source))}</div>;
}

/** The Markdown mark (a rounded frame with an M and a down arrow), drawn in the current colour: no fill behind it, no outline of another colour. */
export function MarkdownLogo() {
  return (
    <svg viewBox="0 0 208 128" role="img" aria-label="Markdown" focusable="false">
      <rect x="5" y="5" width="198" height="118" rx="14" fill="none" stroke="currentColor" strokeWidth="10" />
      <path fill="currentColor" d="M30 98V30h20l20 25 20-25h20v68H90V59L70 84 50 59v39zm125 0l-30-33h20V30h20v35h20z" />
    </svg>
  );
}
