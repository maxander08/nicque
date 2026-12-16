// NMS — Chinese script helpers. Traditional and Simplified names of a place are the same place: everything is compared after folding both into
// one form, and a name is written in the script of the interface language when only the other script is known.
// The character tables are generated from OpenCC (scripts/build-nms.mjs, data/script.ts).
import { SCRIPT_S, SCRIPT_T } from './data/script';

let t2s: Map<string, string> | null = null;
let s2t: Map<string, string[]> | null = null;
let hansOnly: Set<string> | null = null;
let hantOnly: Set<string> | null = null;

function build() {
  if (t2s) return;
  t2s = new Map(); s2t = new Map(); hansOnly = new Set(); hantOnly = new Set();
  const T = [...SCRIPT_T], S = [...SCRIPT_S];
  T.forEach((t, i) => {
    t2s!.set(t, S[i]);
    const list = s2t!.get(S[i]) ?? [];
    list.push(t);
    s2t!.set(S[i], list);
    if (t !== S[i]) hantOnly!.add(t);
  });
  for (const s of S) if (!t2s.has(s)) hansOnly.add(s);
}

export const hasCJK = (s: string) => /[\u3400-\u9fff\uf900-\ufaff]/.test(s);

/** Every Traditional (or variant) character of the text written as its Simplified form. */
export function toHans(s: string): string {
  build();
  let out = '';
  for (const ch of s) out += t2s!.get(ch) ?? ch;
  return out;
}

/** Simplified characters written in their usual Traditional form (the first one the table knows). */
export function toHant(s: string): string {
  build();
  let out = '';
  for (const ch of s) { const l = s2t!.get(ch); out += l && !t2s!.has(ch) ? l[0] : ch; }
  return out;
}

/** Which script a text is written in, judged by the characters that exist in one script only. */
export function scriptOf(s: string): 'hans' | 'hant' | 'none' {
  build();
  let a = 0, b = 0;
  for (const ch of s) { if (hantOnly!.has(ch)) b++; else if (hansOnly!.has(ch)) a++; }
  return a === b ? 'none' : a > b ? 'hans' : 'hant';
}
/** The text in Simplified Chinese when it is Traditional, as it is otherwise. */
export const asHans = (s: string) => (scriptOf(s) === 'hant' ? toHans(s) : s);
/** The text in Traditional Chinese when it is Simplified, as it is otherwise. */
export const asHant = (s: string) => (scriptOf(s) === 'hans' ? toHant(s) : s);

/**
 * Text as it is compared: width and case folded, accents taken off, Chinese in one script, everything but letters, digits and Han
 * characters turned into single spaces.
 */
export function fold(s: string): string {
  return toHans(s.normalize('NFKC').toLowerCase())
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss').replace(/[œ]/g, 'oe').replace(/[æ]/g, 'ae').replace(/ø/g, 'o').replace(/đ/g, 'd').replace(/ł/g, 'l')
    .replace(/[^\p{L}\p{N}\u3400-\u9fff]+/gu, ' ')
    .trim().replace(/\s+/g, ' ');
}

/** A regular-expression piece for one character that also matches its other-script forms: 台 → [台臺]. */
export function variantClass(ch: string): string {
  build();
  const f = t2s!.get(ch) ?? ch;
  const all = new Set<string>([ch, f, ...(s2t!.get(f) ?? [])]);
  const esc = [...all].map((c) => c.replace(/[\]\\^-]/g, '\\$&'));
  return all.size > 1 ? `[${esc.join('')}]` : ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** A pattern that finds a Chinese text whatever script it is written in. */
export const cjkPattern = (s: string) => [...s].map(variantClass).join('');
