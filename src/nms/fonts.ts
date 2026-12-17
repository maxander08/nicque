// NMS — the typefaces of the names on a map. Every label is written in English and in its own script (Xi'an / 西安, Riyadh / الرياض), so a map needs more
// than one script at a time. The rule (the same as the rest of the app): Instrument Sans for every character it has, and a Noto Sans face (Google Fonts,
// SIL OFL) for every other script, never a system font.
//   • Latin (and extended Latin): Instrument Sans, bundled with the app.
//   • Chinese: Noto Sans SC / Noto Sans TC, bundled with the app (Traditional text takes the TC face first).
//   • Every other script (Arabic, Hebrew, Devanagari, Bengali, Thai, Cyrillic, Greek, Korean, Japanese …): the matching Noto Sans family from Google Fonts,
//     asked for the first time a label needs it. Google serves it in small unicode-range slices, so only the slices of the characters on screen are
//     downloaded. Until a face has arrived, the label is drawn again as soon as it does (onFontLoad).
import { asHans } from './script';
import { onlineServices } from './online';

const SCRIPTS: [RegExp, string][] = [
  [/[\u0370-\u03ff\u1f00-\u1fff\u0400-\u052f\u2de0-\u2dff\ua640-\ua69f]/, 'Noto Sans'], // Greek and Cyrillic
  [/[\u0590-\u05ff\ufb1d-\ufb4f]/, 'Noto Sans Hebrew'],
  [/[\u0600-\u06ff\u0750-\u077f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff]/, 'Noto Sans Arabic'],
  [/[\u0530-\u058f]/, 'Noto Sans Armenian'],
  [/[\u0900-\u097f]/, 'Noto Sans Devanagari'],
  [/[\u0980-\u09ff]/, 'Noto Sans Bengali'],
  [/[\u0a00-\u0a7f]/, 'Noto Sans Gurmukhi'],
  [/[\u0a80-\u0aff]/, 'Noto Sans Gujarati'],
  [/[\u0b80-\u0bff]/, 'Noto Sans Tamil'],
  [/[\u0c00-\u0c7f]/, 'Noto Sans Telugu'],
  [/[\u0c80-\u0cff]/, 'Noto Sans Kannada'],
  [/[\u0d00-\u0d7f]/, 'Noto Sans Malayalam'],
  [/[\u0d80-\u0dff]/, 'Noto Sans Sinhala'],
  [/[\u0e00-\u0e7f]/, 'Noto Sans Thai'],
  [/[\u0e80-\u0eff]/, 'Noto Sans Lao'],
  [/[\u0f00-\u0fff]/, 'Noto Serif Tibetan'],
  [/[\u1000-\u109f]/, 'Noto Sans Myanmar'],
  [/[\u10a0-\u10ff]/, 'Noto Sans Georgian'],
  [/[\u1200-\u139f]/, 'Noto Sans Ethiopic'],
  [/[\u1780-\u17ff]/, 'Noto Sans Khmer'],
  [/[\u1800-\u18af]/, 'Noto Sans Mongolian'],
  [/[\uac00-\ud7af\u1100-\u11ff\u3130-\u318f]/, 'Noto Sans KR'],
  [/[\u3040-\u30ff\u31f0-\u31ff]/, 'Noto Sans JP'],
];
const HAN = /[\u2e80-\u2fdf\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

/** The Noto family of every script a text holds that Instrument Sans (and the bundled Chinese faces) do not cover. */
export function familiesFor(text: string): string[] {
  const out: string[] = [];
  for (const [re, fam] of SCRIPTS) if (re.test(text)) out.push(fam);
  return out;
}

const asked = new Set<string>();
const ready = new Set<string>();
const subs = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
export const onFontLoad = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
const later = () => { if (timer) return; timer = setTimeout(() => { timer = null; subs.forEach((f) => f()); }, 60); };

/** Asks for the faces a text needs (once per family, ever). Answers true when a face is still on its way. */
export function needFonts(text: string): boolean {
  // “Show online map services” off: no stylesheet is asked of Google. The label keeps the bundled faces (Instrument Sans, Noto Sans SC / TC) and the system's sans-serif.
  if (typeof document === 'undefined' || !onlineServices()) return false;
  let waiting = false;
  for (const fam of familiesFor(text)) {
    if (ready.has(fam)) continue;
    waiting = true;
    if (asked.has(fam)) continue;
    asked.add(fam);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = `https://fonts.googleapis.com/css2?family=${fam.replace(/ /g, '+')}:wght@400;600&display=swap`;
    link.dataset.nmsFont = fam;
    document.head.appendChild(link);
    const load = () => (document.fonts ? document.fonts.load(`400 14px "${fam}"`, text).then(() => document.fonts.load(`600 14px "${fam}"`, text)) : Promise.resolve([]));
    link.addEventListener('load', () => { load().catch(() => undefined).finally(() => { ready.add(fam); later(); }); });
    link.addEventListener('error', () => { asked.delete(fam); ready.add(fam); }); // offline or blocked: the label keeps the faces it has
  }
  // a face that is ready may still be missing the slice of a new character: ask for that one too
  for (const fam of familiesFor(text)) if (ready.has(fam) && document.fonts && !document.fonts.check(`400 14px "${fam}"`, text)) { document.fonts.load(`400 14px "${fam}"`, text).then(later, () => undefined); document.fonts.load(`600 14px "${fam}"`, text).then(later, () => undefined); }
  return waiting;
}

/** The canvas font family list for a text: Instrument Sans first, then the Noto faces of the scripts in it. */
export function fontStack(text: string): string {
  const fams = familiesFor(text);
  const han = HAN.test(text);
  const trad = han && asHans(text) !== text;
  const cjk = trad ? '"Noto Sans TC", "Noto Sans SC"' : '"Noto Sans SC", "Noto Sans TC"';
  const kana = fams.includes('Noto Sans JP');
  const hangul = fams.includes('Noto Sans KR');
  const rest = fams.filter((f) => f !== 'Noto Sans JP' && f !== 'Noto Sans KR').map((f) => `"${f}"`);
  const list = ['"Instrument Sans"', ...rest];
  if (kana) list.push('"Noto Sans JP"');
  if (hangul) list.push('"Noto Sans KR"');
  list.push(cjk);
  list.push('sans-serif');
  return list.join(', ');
}
