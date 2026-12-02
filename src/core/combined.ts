// Combined units: any number of units multiplied and divided into one, such as s², km/s², N·m or kg·m/s².
// Pure data and maths, no browser objects. Every unit of the Unit Converter's table (core/units.ts) can be a term, with any SI
// prefix and any whole-number power, so there is no limit on how many units are combined or in which way.
//
// A term is `<prefix><unit>^<power>`. Two combined units convert into each other when they measure the same thing, which is
// decided by their dimension: the powers of the base quantities (second, metre, kilogram, ampere …) they add up to.
import { PREFIXES, PREFIX_EXP, tidy } from './quantities';
import { CONV_BY_SYM, CONV_UNITS, cScaleOf, type ConvUnit } from './units';
import { leadExp, parseDec, toPlain, type Dec } from './decimal';
import * as D from './decmath';
import { fromBaseExact, mulSize, powSize, toBaseExact, ONE_SIZE, type Scale, type Size } from './exactqty';

export interface Term { prefix: string; unit: string; exp: number }

// ---- what each kind of unit is made of ---------------------------------------------------------------------------------------

const DIM_KEYS = ['kg', 'm', 's', 'A', 'K', 'mol', 'cd', 'rad', 'sr', 'B'];
type Dim = number[];

const dimOfSpec = (spec: string): Dim => {
  const d = DIM_KEYS.map(() => 0);
  for (const part of spec.split(' ')) {
    const m = /^([A-Za-z]+)(-?\d+)?$/.exec(part);
    if (m) d[DIM_KEYS.indexOf(m[1])] += m[2] === undefined ? 1 : Number(m[2]);
  }
  return d;
};

/** Each group of units in terms of the base quantities. */
const GROUP_DIM: Record<string, string> = {
  time: 's', length: 'm', mass: 'kg', current: 'A', temperature: 'K', substance: 'mol', luminous: 'cd', angle: 'rad', solid: 'sr', data: 'B',
  frequency: 's-1', activity: 's-1', force: 'kg m s-2', pressure: 'kg m-1 s-2', energy: 'kg m2 s-2', power: 'kg m2 s-3', charge: 'A s',
  voltage: 'kg m2 s-3 A-1', capacitance: 'kg-1 m-2 s4 A2', resistance: 'kg m2 s-3 A-2', conductance: 'kg-1 m-2 s3 A2', flux: 'kg m2 s-2 A-1',
  density: 'kg s-2 A-1', inductance: 'kg m2 s-2 A-2', lumflux: 'cd sr', illuminance: 'cd sr m-2', dose: 'm2 s-2', equivalent: 'm2 s-2',
  catalytic: 'mol s-1', volume: 'm3', area: 'm2', field: 'A m-1', kinematic: 'm2 s-1', dynamic: 'kg m-1 s-1', acceleration: 'm s-2',
  exposure: 'A s kg-1', speed: 'm s-1',
};
const DIM_BY_GROUP = new Map(Object.entries(GROUP_DIM).map(([g, spec]) => [g, dimOfSpec(spec)]));

/** The coherent SI unit of each dimension that has a name of its own (N, J, W, Pa …). The first one listed wins a tie (Hz over Bq). */
const NAMED_SI: [string, string][] = [
  ['Hz', 's-1'], ['N', 'kg m s-2'], ['Pa', 'kg m-1 s-2'], ['J', 'kg m2 s-2'], ['W', 'kg m2 s-3'], ['C', 'A s'], ['V', 'kg m2 s-3 A-1'],
  ['F', 'kg-1 m-2 s4 A2'], ['Ω', 'kg m2 s-3 A-2'], ['S', 'kg-1 m-2 s3 A2'], ['Wb', 'kg m2 s-2 A-1'], ['T', 'kg s-2 A-1'], ['H', 'kg m2 s-2 A-2'],
  ['lm', 'cd sr'], ['lx', 'cd sr m-2'], ['kat', 'mol s-1'],
];
const NAMED_BY_DIM = new Map(NAMED_SI.map(([sym, spec]) => [dimOfSpec(spec).join(','), sym]));

const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n: number) => (n === 1 ? '' : String(n).replace(/\d/g, (d) => SUP[Number(d)]).replace('-', '⁻'));

// ---- units that can be a term --------------------------------------------------------------------------------------------------

/**
 * Units that already hold a power or a division in their name (m², ft³, km/h, BTU/h, cd·sr): they are built from the plain units here.
 * The square degree is the one exception: it is a solid angle (sr), which °² is not, so it is a term of its own.
 */
const isCompoundSymbol = (sym: string) => sym !== 'deg²' && /[/²³·]/.test(sym);

/** Every unit a term can be, in the order the converter lists its groups. */
export const TERM_UNITS: ConvUnit[] = CONV_UNITS.filter((u) => !isCompoundSymbol(u.sym));
/** The ways a unit is spelled in typed text, longest first: a superscript has become `^2` by the time the text is read. */
const SPELLINGS: { spelling: string; sym: string }[] = TERM_UNITS.flatMap((u) => [{ spelling: u.sym, sym: u.sym }, ...(u.sym.includes('²') ? [{ spelling: u.sym.replace('²', '^2'), sym: u.sym }] : [])])
  .sort((a, b) => b.spelling.length - a.spelling.length);

const POW = (e: number) => Number(`1e${e}`);

/** A term with the same prefix and unit as another is one term with the powers added; a power of 0 drops out. */
export function mergeTerms(terms: Term[]): Term[] {
  const out: Term[] = [];
  for (const t of terms) {
    const hit = out.find((x) => x.prefix === t.prefix && x.unit === t.unit);
    if (hit) hit.exp += t.exp;
    else out.push({ ...t });
  }
  return out.filter((t) => t.exp !== 0);
}

/** The dimension of a combined unit: the same for two units that measure the same thing. */
export function dimension(terms: Term[]): Dim {
  const d = DIM_KEYS.map(() => 0);
  for (const t of terms) {
    const u = CONV_BY_SYM.get(t.unit);
    const base = u && DIM_BY_GROUP.get(u.group);
    if (base) base.forEach((x, i) => { d[i] += x * t.exp; });
  }
  return d;
}

/** The unit's powers of the base quantities, written as a unit: N for force, J for energy, kg·m²/s³ for a power per length. */
export function siSymbol(dim: Dim): string {
  return NAMED_BY_DIM.get(dim.join(',')) ?? formatUnit(DIM_KEYS.map((unit, i) => ({ prefix: '', unit, exp: dim[i] })).filter((t) => t.exp !== 0));
}

/** Size of one `prefix` + `unit` in the unit's own base. The settings never put a prefix on a unit that takes none; typed text may (kft). */
const termScale = (t: Term, u: ConvUnit) => POW(PREFIX_EXP[t.prefix] ?? 0) * u.factor;

/**
 * A single unit with the power 1 keeps its offset (25 °C is 298.15 K). Inside a combination a temperature scale is a difference
 * of temperature (J/(kg·°C)), so its offset is left out.
 */
const offsetOf = (terms: Term[]) => (terms.length === 1 && terms[0].exp === 1 ? CONV_BY_SYM.get(terms[0].unit)?.offset ?? 0 : 0);

/** Size of one combined unit in the coherent SI unit of its dimension. NaN when a term names no unit. */
function sizeOf(terms: Term[]): number {
  let k = 1;
  for (const t of terms) {
    const u = CONV_BY_SYM.get(t.unit);
    if (!u) return NaN;
    k *= Math.pow(termScale(t, u), t.exp);
  }
  return k;
}

/** The value, in the coherent SI unit of the combination, of `amount` written in `terms`. */
export const toBase = (amount: number, terms: Term[]): number => amount * sizeOf(terms) + offsetOf(terms);
/** The amount that, written in `terms`, equals `base` in the coherent SI unit. */
export const fromBase = (base: number, terms: Term[]): number => (base - offsetOf(terms)) / sizeOf(terms);

// ---- exact conversion ----------------------------------------------------------------------------------------------------------
// The same maths on exact decimals (see exactqty.ts): no digit is lost to a double or to 12 significant digits.

/** The exact size and offset of a combination, or null when a term names no unit. */
export function scaleOfTerms(terms: Term[]): Scale | null {
  let size: Size = ONE_SIZE;
  for (const t of terms) {
    const u = CONV_BY_SYM.get(t.unit);
    const sc = u && cScaleOf(t.prefix, t.unit);
    if (!sc) return null;
    size = mulSize(size, powSize(sc, t.exp));
  }
  const one = terms.length === 1 && terms[0].exp === 1 ? cScaleOf(terms[0].prefix, terms[0].unit) : null;
  return { ...size, offset: one ? one.offset : D.ZERO };
}
/** The value, in the coherent SI unit of the combination, of `amount` written in `terms`, exactly. Null when a term names no unit. */
export function toBaseDec(amount: Dec, terms: Term[]): Dec | null {
  const s = scaleOfTerms(terms);
  return s ? toBaseExact(amount, s) : null;
}
/** The amount that, written in `terms`, equals `base` in the coherent SI unit, exactly. Null when a term names no unit. */
export function fromBaseDec(base: Dec, terms: Term[]): Dec | null {
  const s = scaleOfTerms(terms);
  return s ? fromBaseExact(base, s) : null;
}
/** `<amount><unit>` with every digit of the amount kept: 9.8m/s². */
export function fmtCombinedDec(amount: Dec, terms: Term[]): string {
  const u = formatUnit(terms), s = toPlain(amount);
  return u === '1' ? s : s + (u.startsWith('1/') ? u.slice(1) : u);
}
/** The prefix (a step of 1000, or none) that, put on the first term, puts the amount nearest to 1 … 999, decided on every digit. */
export function autoPrefixForDec(base: Dec, terms: Term[]): string {
  const first = terms[0] && CONV_BY_SYM.get(terms[0].unit);
  if (!first || first.noPrefix || D.isZero(base)) return '';
  let best = '', bestScore = Infinity;
  for (const p of ['', ...PREFIXES.filter((x) => x.exp % 3 === 0).map((x) => x.sym)]) {
    const v = fromBaseDec(base, [{ ...terms[0], prefix: p }, ...terms.slice(1)]);
    if (!v || D.isZero(v)) continue;
    // How far the leading digit is from the middle of 1 … 999 (10^1.5): measured on the position of the leading digit.
    const score = Math.abs(leadExp(v) + 0.5 - 1.5);
    const nearer = Math.abs(PREFIX_EXP[p] ?? 0) < Math.abs(PREFIX_EXP[best] ?? 0);
    if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && nearer)) { best = p; bestScore = score; }
  }
  return best;
}

/** Do these two combinations measure the same thing, so that one converts into the other? */
export const sameKind = (a: Term[], b: Term[]) => dimension(a).join(',') === dimension(b).join(',');

/** `1/s²`, `km/s²`, `N·m`, `kg·m/s²`, `mol/(L·s)`: the unit written the usual way. The empty combination is `1`. */
export function formatUnit(terms: Term[]): string {
  const one = (t: Term, e: number) => (e !== 1 && t.unit.includes('²') ? `(${t.prefix}${t.unit})${sup(e)}` : `${t.prefix}${t.unit}${sup(e)}`);
  const list = mergeTerms(terms);
  const top = list.filter((t) => t.exp > 0).map((t) => one(t, t.exp)).join('·');
  const bottom = list.filter((t) => t.exp < 0).map((t) => one(t, -t.exp));
  if (!bottom.length) return top || '1';
  return `${top || '1'}/${bottom.length > 1 ? `(${bottom.join('·')})` : bottom[0]}`;
}

/** `<amount><unit>` with the unit joined on: 9.8m/s². A unit with nothing on top reads 5/s. */
export function fmtCombined(amount: number, terms: Term[]): string {
  const u = formatUnit(terms);
  const t = tidy(amount);
  const s = String(Object.is(t, -0) ? 0 : t);
  return u === '1' ? s : s + (u.startsWith('1/') ? u.slice(1) : u);
}

/** The prefix (a step of 1000, or none) that, put on the first term, puts the amount nearest to 1 … 999. */
export function autoPrefixFor(base: number, terms: Term[]): string {
  const first = terms[0] && CONV_BY_SYM.get(terms[0].unit);
  if (!first || first.noPrefix || !Number.isFinite(base) || base === 0) return '';
  let best = '', bestScore = Infinity;
  for (const p of ['', ...PREFIXES.filter((x) => x.exp % 3 === 0).map((x) => x.sym)]) {
    const v = Math.abs(tidy(fromBase(base, [{ ...terms[0], prefix: p }, ...terms.slice(1)])));
    if (!Number.isFinite(v) || v === 0) continue;
    const score = Math.abs(Math.log10(v) - 1.5);
    const nearer = Math.abs(PREFIX_EXP[p] ?? 0) < Math.abs(PREFIX_EXP[best] ?? 0);
    if (score < bestScore - 1e-9 || (Math.abs(score - bestScore) <= 1e-9 && nearer)) { best = p; bestScore = score; }
  }
  return best;
}

// ---- reading text ------------------------------------------------------------------------------------------------------------

export type UnitParse = { ok: true; terms: Term[] } | { ok: false; error: string };
export type CombinedParse = { ok: true; amount: number; dec: Dec; terms?: Term[] } | { ok: false; error: string };

const SUPERSCRIPT: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };

/** Typographic look-alikes (µ, Ω, Å, ℃, ×, ⋅ …) and superscript powers (s⁻²) become the plain spelling (s^-2). */
function normalize(input: string): string {
  return input
    .replace(/\u2212/g, '-').replace(/\u00b5/g, 'μ').replace(/\u2126/g, 'Ω').replace(/\u212b/g, 'Å').replace(/\u2103/g, '°C').replace(/\u2109/g, '°F')
    .replace(/\u00ba(?=C|F|Ra|R[ée]|De|N|R[øo])/g, '°').replace(/NM/g, 'nmi').replace(/H2O/g, 'H₂O').replace(/(?:Phi|Φ)0(?![\d.])/g, 'Φ₀').replace(/([aG])0(?=$|[·/()\s*⋅∙•×÷])/g, '$1₀').replace(/[⋅∙•×*]/g, '·').replace(/÷/g, '/').replace(/\s+per\s+/gi, '/')
    .replace(/[⁻⁺]?[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (s) => '^' + [...s].map((ch) => SUPERSCRIPT[ch]).join(''))
    .trim();
}

/**
 * Split a run such as `Nm`, `kgm2s-2` or `m^2` (no separators) into units. The reading with the fewest units wins, then the fewest
 * prefixes. A prefix on a unit that takes none (mft, kgf, k°Ré) is how the Quantities modules write such a unit, so it is a reading
 * too: it beats two units (mft is a milli-foot, not a metre-foot) but not one (min is a minute, not a milli-inch).
 */
function readRun(run: string): Term[] | null {
  const memo = new Map<number, { cost: number; terms: Term[] } | null>();
  const best = (i: number): { cost: number; terms: Term[] } | null => {
    if (i === run.length) return { cost: 0, terms: [] };
    if (memo.has(i)) return memo.get(i)!;
    let win: { cost: number; terms: Term[] } | null = null;
    for (const p of ['', ...PREFIXES.map((x) => x.sym)]) {
      if (!run.startsWith(p, i)) continue;
      for (const { spelling, sym } of SPELLINGS) {
        if (!run.startsWith(spelling, i + p.length)) continue;
        const unprefixed = p !== '' && CONV_BY_SYM.get(sym)!.noPrefix;
        let j = i + p.length + spelling.length, exp = 1;
        const m = /^\^?([+-]?\d+)/.exec(run.slice(j));
        if (m) { exp = Number(m[1]); j += m[0].length; }
        const rest = best(j);
        if (!rest) continue;
        const cost = 100 + (p ? 1 : 0) + (unprefixed ? 50 : 0) + rest.cost;
        if (!win || cost < win.cost) win = { cost, terms: [{ prefix: p, unit: sym, exp }, ...rest.terms] };
      }
    }
    memo.set(i, win);
    return win;
  };
  return best(0)?.terms ?? null;
}

/** Read a combined unit: `km/s^2`, `N·m`, `kg*m/s²`, `mol/(L·s)`, `m s^-2`. A `/` divides the one unit (or bracket) after it, working left to right. */
export function parseUnit(input: string): UnitParse {
  const text = normalize(input).replace(/\s*([/·^()])\s*/g, '$1').replace(/\s+/g, '·');
  let pos = 0;
  const fail = (error: string): never => { throw new Error(error); };

  const exponent = (): number => {
    const m = /^\^?([+-]?\d+)/.exec(text.slice(pos));
    if (!m) return 1;
    pos += m[0].length;
    return Number(m[1]);
  };
  const atom = (): Term[] => {
    if (text[pos] === '(') {
      pos++;
      const inner = expr();
      if (text[pos] !== ')') fail('A bracket in the unit isn’t closed.');
      pos++;
      const e = exponent();
      return inner.map((t) => ({ ...t, exp: t.exp * e }));
    }
    const start = pos;
    while (pos < text.length && !'·/()'.includes(text[pos])) pos++;
    const run = text.slice(start, pos);
    if (!run) return fail('A unit is missing next to a “·” or “/”.');
    return readRun(run) ?? fail(`“${run.slice(0, 16)}” isn’t a known unit.`);
  };
  const expr = (): Term[] => {
    let out: Term[] = [];
    let sign = text[pos] === '/' ? -1 : 1; // a unit that starts with “/” is one over what follows: /s
    if (sign < 0) pos++;
    for (;;) {
      out = out.concat(atom().map((t) => ({ ...t, exp: t.exp * sign })));
      if (pos >= text.length || text[pos] === ')') return out;
      if (text[pos] === '·' || text[pos] === '/') sign = text[pos++] === '/' ? -1 : 1;
      else sign = 1; // two units side by side multiply
    }
  };

  if (!text) return { ok: false, error: 'The unit is empty.' };
  try {
    const terms = expr();
    if (pos < text.length) return { ok: false, error: 'A bracket in the unit isn’t opened.' };
    return { ok: true, terms: mergeTerms(terms) };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'That isn’t a unit.' };
  }
}

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/;

/** Read `<amount><combined unit>`: 9.8 m/s², 5kN·m, 120km/h. Text that is only a number has no unit. */
export function parseCombined(input: string): CombinedParse {
  const m = NUMBER.exec(normalize(input));
  if (!m) return { ok: false, error: `“${input.trim().slice(0, 24)}” isn’t a quantity. Write an amount followed by a unit, like 9.8m/s².` };
  const parsed = parseDec(m[1]);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const dec = parsed.dec, amount = Number(m[1]);
  if (m[2].trim() === '') return { ok: true, amount, dec };
  const u = parseUnit(m[2]);
  return u.ok ? { ok: true, amount, dec, terms: u.terms } : u;
}
