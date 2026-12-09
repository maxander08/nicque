// The pure half of the file viewers: what a file's bytes say it is, how a source file is split into coloured runs, what an MP3's
// tag holds, and the arithmetic of zoom and of paging through a long document. No DOM, no storage, no React, so all of it is tested
// in Node (core/viewer.test.ts). The viewers themselves live in ui/viewer/.

// ---- what the bytes say ------------------------------------------------------------------------------------------------------

export type SniffKind = 'pdf' | 'image' | 'audio' | 'video' | 'media' | 'archive';
export interface Sniffed { kind: SniffKind; format: string; mime: string }

const ascii = (b: Uint8Array, at: number, s: string) => {
  if (at + s.length > b.length) return false;
  for (let i = 0; i < s.length; i++) if (b[at + i] !== s.charCodeAt(i)) return false;
  return true;
};

/**
 * Identify a file by its first bytes. Returns `null` when nothing known matches (which is normal for text). “media” means a container
 * that can hold sound or picture (Ogg, Matroska, WebM): the caller must not call it a mismatch for either.
 * Only the signatures of the formats Nicque has a viewer for are recognised; this is not a general file(1).
 */
export function sniffFormat(b: Uint8Array): Sniffed | null {
  if (b.length < 4) return null;
  const head = b.subarray(0, Math.min(b.length, 1024));
  for (let i = 0; i + 5 <= head.length; i++) if (head[i] === 0x25 && ascii(head, i, '%PDF-')) return { kind: 'pdf', format: 'PDF', mime: 'application/pdf' };
  if (b[0] === 0x89 && ascii(b, 1, 'PNG\r\n')) return { kind: 'image', format: 'PNG', mime: 'image/png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { kind: 'image', format: 'JPEG', mime: 'image/jpeg' };
  if (ascii(b, 0, 'GIF87a') || ascii(b, 0, 'GIF89a')) return { kind: 'image', format: 'GIF', mime: 'image/gif' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WEBP')) return { kind: 'image', format: 'WebP', mime: 'image/webp' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'WAVE')) return { kind: 'audio', format: 'WAV', mime: 'audio/wav' };
  if (ascii(b, 0, 'RIFF') && ascii(b, 8, 'AVI ')) return { kind: 'video', format: 'AVI', mime: 'video/x-msvideo' };
  if (ascii(b, 0, 'BM') && b.length > 14) return { kind: 'image', format: 'BMP', mime: 'image/bmp' };
  if ((ascii(b, 0, 'II') && b[2] === 0x2a && b[3] === 0) || (ascii(b, 0, 'MM') && b[2] === 0 && b[3] === 0x2a)) return { kind: 'image', format: 'TIFF', mime: 'image/tiff' };
  if (ascii(b, 4, 'ftyp')) {
    const brand = String.fromCharCode(b[8] ?? 32, b[9] ?? 32, b[10] ?? 32, b[11] ?? 32);
    if (brand === 'M4A ' || brand === 'M4B ') return { kind: 'audio', format: 'M4A', mime: 'audio/mp4' };
    if (brand === 'qt  ') return { kind: 'video', format: 'MOV', mime: 'video/quicktime' };
    return { kind: 'video', format: 'MP4', mime: 'video/mp4' };
  }
  if (b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3) return { kind: 'media', format: 'Matroska / WebM', mime: 'video/webm' };
  if (ascii(b, 0, 'OggS')) return { kind: 'media', format: 'Ogg', mime: 'audio/ogg' };
  if (ascii(b, 0, 'fLaC')) return { kind: 'audio', format: 'FLAC', mime: 'audio/flac' };
  if (ascii(b, 0, 'ID3')) return { kind: 'audio', format: 'MP3', mime: 'audio/mpeg' };
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return { kind: 'audio', format: 'AAC', mime: 'audio/aac' };
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return { kind: 'audio', format: 'MP3', mime: 'audio/mpeg' };
  if (b[0] === 0x50 && b[1] === 0x4b && (b[2] === 3 || b[2] === 5) && (b[3] === 4 || b[3] === 6)) return { kind: 'archive', format: 'ZIP', mime: 'application/zip' };
  if (b[0] === 0x1f && b[1] === 0x8b) return { kind: 'archive', format: 'GZIP', mime: 'application/gzip' };
  // SVG is text: look for the root element in the first bytes.
  const start = new TextDecoder('utf-8').decode(head.subarray(0, 600)).replace(/^\uFEFF/, '').trimStart();
  if (/^<svg[\s>]/i.test(start) || (/^<\?xml/i.test(start) && /<svg[\s>]/i.test(start))) return { kind: 'image', format: 'SVG', mime: 'image/svg+xml' };
  return null;
}

const family = (k: SniffKind) => (k === 'audio' || k === 'video' || k === 'media' ? 'av' : k);

/**
 * When the file's own category (what the node says it holds) disagrees with what its bytes are, the format the bytes are; otherwise
 * `null`. Only the categories that have a dedicated viewer are checked, and an ambiguous container never counts as a mismatch.
 */
export function contentMismatch(category: string, sniffed: Sniffed | null): string | null {
  if (!sniffed) return null;
  if (category !== 'pdf' && category !== 'image' && category !== 'audio' && category !== 'video') return null;
  const want = category === 'audio' || category === 'video' ? 'av' : category;
  return family(sniffed.kind) === want ? null : sniffed.format;
}

// ---- source code ---------------------------------------------------------------------------------------------------------------

export type TokType = 'plain' | 'comment' | 'string' | 'number' | 'keyword' | 'tag';
export interface Tok { t: TokType; v: string }

interface LangDef {
  name: string;
  line?: string[];
  block?: [string, string];
  quotes: string;
  /** Quote characters whose string may run over several lines (JavaScript's template literal). */
  multi?: string;
  triple?: boolean;
  keywords: string;
  ci?: boolean;
  markup?: boolean;
}

const C_KW = 'break case catch class const continue default delete do else enum export extends false finally for function if import in instanceof interface let new null of return static super switch this throw true try typeof undefined var void while with yield async await from as type implements public private protected readonly namespace abstract declare';
const LANGS: Record<string, LangDef> = {
  js: { name: 'JavaScript', line: ['//'], block: ['/*', '*/'], quotes: '"\'`', multi: '`', keywords: C_KW },
  json: { name: 'JSON', quotes: '"', keywords: 'true false null' },
  css: { name: 'CSS', block: ['/*', '*/'], quotes: '"\'', keywords: 'important and or not' },
  html: { name: 'HTML', block: ['<!--', '-->'], quotes: '"\'', keywords: '', markup: true },
  py: { name: 'Python', line: ['#'], quotes: '"\'', triple: true, keywords: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield' },
  sh: { name: 'Shell', line: ['#'], quotes: '"\'', keywords: 'if then else elif fi for while do done case esac function in return export local echo exit' },
  sql: { name: 'SQL', line: ['--'], block: ['/*', '*/'], quotes: '"\'', ci: true, keywords: 'select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit as and or not null primary key foreign references distinct union all case when then else end' },
  c: { name: 'C / C++', line: ['//'], block: ['/*', '*/'], quotes: '"\'', keywords: 'auto break case char const continue default do double else enum extern float for goto if inline int long register return short signed sizeof static struct switch typedef union unsigned void volatile while class namespace template typename public private protected new delete bool true false nullptr using' },
  go: { name: 'Go', line: ['//'], block: ['/*', '*/'], quotes: '"\'`', multi: '`', keywords: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var true false nil' },
  rs: { name: 'Rust', line: ['//'], block: ['/*', '*/'], quotes: '"', keywords: 'as break const continue crate else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while async await dyn' },
  yaml: { name: 'YAML', line: ['#'], quotes: '"\'', keywords: 'true false null yes no' },
};
const EXT: Record<string, string> = {
  js: 'js', mjs: 'js', cjs: 'js', jsx: 'js', ts: 'js', tsx: 'js', java: 'js', php: 'js', json: 'json', css: 'css', html: 'html', htm: 'html', xml: 'html', svg: 'html',
  py: 'py', sh: 'sh', bash: 'sh', bat: 'sh', sql: 'sql', c: 'c', h: 'c', cpp: 'c', hpp: 'c', go: 'go', rs: 'rs', yml: 'yaml', yaml: 'yaml',
};
const kwSets = new Map<string, Set<string>>();
const kwOf = (id: string): Set<string> => {
  let s = kwSets.get(id);
  if (!s) { const d = LANGS[id]; s = new Set(d.keywords.split(' ').filter(Boolean).map((w) => (d.ci ? w.toLowerCase() : w))); kwSets.set(id, s); }
  return s;
};

/** The highlighting language for a file extension, or `null` when there is none (the file is shown as plain text). */
export const langOfExt = (ext: string): string | null => EXT[ext.toLowerCase()] ?? null;
export const langName = (id: string): string => LANGS[id]?.name ?? id;
/** Above this many characters the viewer does not colour the text: tokenising has to stay far below a frame. */
export const HIGHLIGHT_MAX_CHARS = 400_000;

type State = '' | { end: string };

/** Split one line into runs. `state` is where the previous line ended (inside a block comment or a multi-line string), and the new one is returned. */
export function tokenizeLine(line: string, id: string, state: State = ''): { toks: Tok[]; state: State } {
  const d = LANGS[id];
  const toks: Tok[] = [];
  const push = (t: TokType, v: string) => {
    if (!v) return;
    const last = toks[toks.length - 1];
    if (last && last.t === t) last.v += v; else toks.push({ t, v });
  };
  let i = 0;
  const n = line.length;
  const closeAt = (end: string, from: number) => { const j = line.indexOf(end, from); return j < 0 ? -1 : j + end.length; };
  if (state) {
    const kind: TokType = state.end === '*/' || state.end === '-->' ? 'comment' : 'string';
    const j = closeAt(state.end, 0);
    if (j < 0) { push(kind, line); return { toks, state }; }
    push(kind, line.slice(0, j));
    i = j; state = '';
  }
  while (i < n) {
    const ch = line[i];
    if (d.block && line.startsWith(d.block[0], i)) {
      const j = closeAt(d.block[1], i + d.block[0].length);
      if (j < 0) { push('comment', line.slice(i)); return { toks, state: { end: d.block[1] } }; }
      push('comment', line.slice(i, j)); i = j; continue;
    }
    if (d.line?.some((p) => line.startsWith(p, i))) { push('comment', line.slice(i)); return { toks, state: '' }; }
    if (d.markup && ch === '<') {
      const j = line.indexOf('>', i);
      push('tag', line.slice(i, j < 0 ? n : j + 1)); i = j < 0 ? n : j + 1; continue;
    }
    if (d.triple && (line.startsWith('"""', i) || line.startsWith("'''", i))) {
      const q = line.slice(i, i + 3);
      const j = closeAt(q, i + 3);
      if (j < 0) { push('string', line.slice(i)); return { toks, state: { end: q } }; }
      push('string', line.slice(i, j)); i = j; continue;
    }
    if (d.quotes.includes(ch)) {
      let j = i + 1;
      while (j < n && line[j] !== ch) j += line[j] === '\\' ? 2 : 1;
      if (j >= n) {
        push('string', line.slice(i));
        if (d.multi?.includes(ch)) return { toks, state: { end: ch } };
        i = n; continue;
      }
      push('string', line.slice(i, j + 1)); i = j + 1; continue;
    }
    if (/[0-9]/.test(ch) || (ch === '.' && /[0-9]/.test(line[i + 1] ?? ''))) {
      const m = /^(0[xX][0-9a-fA-F_]+|\d[\d_]*\.?\d*(?:[eE][+-]?\d+)?|\.\d+)/.exec(line.slice(i, i + 64));
      if (m) { push('number', m[0]); i += m[0].length; continue; }
    }
    if (/[A-Za-z_$]/.test(ch)) {
      const m = /^[A-Za-z_$][\w$]*/.exec(line.slice(i, i + 128))!;
      const w = d.ci ? m[0].toLowerCase() : m[0];
      push(kwOf(id).has(w) ? 'keyword' : 'plain', m[0]); i += m[0].length; continue;
    }
    push('plain', ch); i++;
  }
  return { toks, state };
}

/** Tokenises lines on demand, in order, remembering where each line starts: a window far down a long file costs only the lines before it, once. */
export class LineHighlighter {
  private states: State[] = [''];
  private cache = new Map<number, Tok[]>();
  constructor(private lines: string[], private id: string) {}
  tokens(i: number): Tok[] {
    const hit = this.cache.get(i);
    if (hit) return hit;
    // states[k] is where line k starts; extend it up to line i, then tokenise just that line.
    while (this.states.length <= i) {
      const k = this.states.length - 1;
      this.states.push(tokenizeLine(this.lines[k] ?? '', this.id, this.states[k]).state);
    }
    const toks = tokenizeLine(this.lines[i] ?? '', this.id, this.states[i]).toks;
    if (this.cache.size > 4000) this.cache.clear();
    this.cache.set(i, toks);
    return toks;
  }
}

// ---- audio tags ----------------------------------------------------------------------------------------------------------------

export interface AudioTags { title?: string; artist?: string; album?: string; year?: string; picture?: { mime: string; data: Uint8Array } }

const synchsafe = (b: Uint8Array, at: number) => ((b[at] & 0x7f) << 21) | ((b[at + 1] & 0x7f) << 14) | ((b[at + 2] & 0x7f) << 7) | (b[at + 3] & 0x7f);

/** Total size of the ID3v2 tag at the start of a file (header included), from its first 10 bytes; `null` when there is no tag. */
export function id3Length(head: Uint8Array): number | null {
  if (head.length < 10 || !ascii(head, 0, 'ID3') || head[3] < 2 || head[3] > 4) return null;
  return 10 + synchsafe(head, 6) + ((head[5] & 0x10) && head[3] === 4 ? 10 : 0);
}

function decodeText(enc: number, b: Uint8Array): string {
  const label = enc === 1 ? 'utf-16' : enc === 2 ? 'utf-16be' : enc === 3 ? 'utf-8' : 'iso-8859-1';
  return new TextDecoder(label).decode(b).replace(/^\uFEFF/, '');
}
/** Index just past the terminator of a string in the given encoding (a single 0 byte, or a 16-bit 0 for UTF-16). */
function endOfString(b: Uint8Array, from: number, enc: number): number {
  if (enc === 1 || enc === 2) { for (let i = from; i + 1 < b.length; i += 2) if (b[i] === 0 && b[i + 1] === 0) return i + 2; return b.length; }
  for (let i = from; i < b.length; i++) if (b[i] === 0) return i + 1;
  return b.length;
}

/**
 * Title, artist, album, year and cover picture from an ID3v2.2–2.4 tag. Only what is actually in the tag is returned; a field the tag
 * does not carry stays undefined. Files with the tag's “unsynchronisation” flag (rare) are left unread rather than misread.
 */
export function readId3v2(bytes: Uint8Array): AudioTags | null {
  const total = id3Length(bytes);
  if (total === null) return null;
  const ver = bytes[3];
  if (ver < 4 && (bytes[5] & 0x80)) return null;
  const end = Math.min(total, bytes.length);
  const out: AudioTags = {};
  let p = 10;
  if (bytes[5] & 0x40 && ver > 2) { const ext = ver === 4 ? synchsafe(bytes, p) : ((bytes[p] << 24) | (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3]) + 4; p += Math.max(0, ext); }
  const idLen = ver === 2 ? 3 : 4, hdr = ver === 2 ? 6 : 10;
  while (p + hdr <= end) {
    const id = String.fromCharCode(...bytes.subarray(p, p + idLen));
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const size = ver === 2 ? (bytes[p + 3] << 16) | (bytes[p + 4] << 8) | bytes[p + 5] : ver === 4 ? synchsafe(bytes, p + 4) : ((bytes[p + 4] << 24) | (bytes[p + 5] << 16) | (bytes[p + 6] << 8) | bytes[p + 7]) >>> 0;
    const body = bytes.subarray(p + hdr, Math.min(end, p + hdr + size));
    p += hdr + size;
    if (size <= 0 || !body.length) continue;
    const text = (k: 'title' | 'artist' | 'album' | 'year') => {
      if (out[k]) return;
      const s = decodeText(body[0], body.subarray(1)).split('\0')[0].trim();
      if (s) out[k] = k === 'year' ? s.slice(0, 4) : s;
    };
    if (id === 'TIT2' || id === 'TT2') text('title');
    else if (id === 'TPE1' || id === 'TP1') text('artist');
    else if (id === 'TALB' || id === 'TAL') text('album');
    else if (id === 'TDRC' || id === 'TYER' || id === 'TYE') text('year');
    else if ((id === 'APIC' || id === 'PIC') && !out.picture) {
      const enc = body[0];
      let q: number, mime: string;
      if (id === 'PIC') { const f = String.fromCharCode(...body.subarray(1, 4)).toLowerCase(); mime = f === 'png' ? 'image/png' : 'image/jpeg'; q = 4; }
      else { const e = body.indexOf(0, 1); if (e < 0) continue; mime = String.fromCharCode(...body.subarray(1, e)).toLowerCase(); q = e + 1; }
      q += 1; // picture type
      q = endOfString(body, q, enc);
      const data = body.subarray(q);
      if (mime === 'image/jpg') mime = 'image/jpeg';
      if (/^image\/(png|jpeg|gif|webp)$/.test(mime) && data.length > 8) out.picture = { mime, data: data.slice() };
    }
  }
  return out.title || out.artist || out.album || out.year || out.picture ? out : null;
}

// ---- zoom ----------------------------------------------------------------------------------------------------------------------

export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const ZOOM_MIN = 0.1, ZOOM_MAX = 8, ZOOM_STEP = 1.25;
/** One zoom step in or out, kept inside the allowed range and rounded to a whole percent so repeated steps do not drift. */
export const stepZoom = (z: number, dir: 1 | -1, lo = ZOOM_MIN, hi = ZOOM_MAX) => clamp(Math.round(z * (dir > 0 ? ZOOM_STEP : 1 / ZOOM_STEP) * 100) / 100, lo, hi);

/** Scale that makes a w×h picture fit a box (`page`), or fill its width (`width`). Never zero, so a not-yet-measured box cannot collapse the picture. */
export function fitScale(boxW: number, boxH: number, w: number, h: number, mode: 'page' | 'width'): number {
  if (!(w > 0) || !(h > 0) || !(boxW > 0) || !(boxH > 0)) return 1;
  const sw = boxW / w;
  return mode === 'width' ? sw : Math.min(sw, boxH / h);
}

// ---- long documents ------------------------------------------------------------------------------------------------------------

/** Top edge of every page in a column, `gap` between pages and `pad` above the first; the last entry is the total height. */
export function pageOffsets(heights: number[], gap: number, pad: number): number[] {
  const out = new Array<number>(heights.length + 1);
  let y = pad;
  for (let i = 0; i < heights.length; i++) { out[i] = y; y += heights[i] + gap; }
  out[heights.length] = y - gap + pad;
  return out;
}

/** The pages that cross the window [top, top + height] widened by `overscan` on both sides (a half-open index range). Binary search, so 10 000 pages cost nothing. */
export function pageWindow(offsets: number[], heights: number[], top: number, height: number, overscan: number): [number, number] {
  const n = heights.length;
  if (!n) return [0, 0];
  const lo = top - overscan, hi = top + height + overscan;
  let a = 0, b = n - 1;
  while (a < b) { const m = (a + b) >> 1; if (offsets[m] + heights[m] < lo) a = m + 1; else b = m; }
  let e = a;
  while (e < n && offsets[e] <= hi) e++;
  return [a, Math.max(a + 1, e)];
}

/** The page under a line `at` pixels from the top of the column (the nearest page when the line falls in a gap). */
export function pageAt(offsets: number[], heights: number[], at: number): number {
  const n = heights.length;
  if (!n) return 0;
  let a = 0, b = n - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (offsets[m] <= at) a = m; else b = m - 1; }
  return a;
}

/** Number of non-overlapping, case-insensitive occurrences of `q` in `text`. */
export function countMatches(text: string, q: string): number {
  if (!q) return 0;
  const t = text.toLowerCase(), s = q.toLowerCase();
  let n = 0, i = 0;
  while ((i = t.indexOf(s, i)) >= 0) { n++; i += s.length; }
  return n;
}

// ---- failures ------------------------------------------------------------------------------------------------------------------

export type PdfProblem = 'password' | 'invalid' | 'missing' | 'other';
/** Map a pdf.js failure (its exception names) to what the user can act on. */
export function pdfProblem(e: unknown): PdfProblem {
  const name = typeof e === 'object' && e && 'name' in e ? String((e as { name: unknown }).name) : '';
  if (name === 'PasswordException') return 'password';
  if (name === 'InvalidPDFException' || name === 'FormatError') return 'invalid';
  if (name === 'MissingPDFException' || name === 'UnexpectedResponseException') return 'missing';
  return 'other';
}

/** The reason a media element gave (MediaError.code: 1 aborted, 2 network, 3 decode, 4 source not supported). */
export function mediaProblem(code: number | undefined): 'decode' | 'unsupported' | 'read' | 'other' {
  return code === 3 ? 'decode' : code === 4 ? 'unsupported' : code === 2 ? 'read' : 'other';
}
