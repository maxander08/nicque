import type { Ctx, NodeInst, ParamDef, Params } from '../types';
import { PREFIXES, PREFIX_EXP } from '../quantities';
import { CONV_BY_SYM, CONV_GROUPS } from '../units';
import { TERM_UNITS, mergeTerms, parseUnit, type Term } from '../combined';
import { MAX_ITEMS } from '../nest';
import { num, sel } from './kit';

// The settings that make up a combined unit, shared by the Combined Quantity module and the Unit Converter. A combined unit has any
// number of terms; term i is three settings: its SI prefix, its unit and its power (a whole number, negative to divide).

const NONE = 'none';
const AUTO = 'auto';
const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const pow10 = (e: number) => `10${String(e).split('').map((ch) => SUP[ch]).join('')}`;

const prefixOptions = (auto: boolean): [string, string][] => [
  [NONE, 'none (×1)'],
  ...(auto ? [[AUTO, 'auto (best fit)'] as [string, string]] : []),
  ...PREFIXES.map((p) => [p.sym, `${p.sym} · ${p.name} (${pow10(p.exp)})`] as [string, string]),
];

/** The groups people reach for first come first in the list of units; the rest follow in the order of the converter. */
const FIRST = ['length', 'mass', 'time', 'temperature', 'volume', 'speed', 'pressure', 'energy', 'power', 'force', 'angle', 'area', 'data'];
const UNIT_OPTIONS: [string, string][] = (() => {
  const allowed = new Set(TERM_UNITS.map((u) => u.sym));
  const groups = [...FIRST.map((id) => CONV_GROUPS.find((g) => g.id === id)!), ...CONV_GROUPS.filter((g) => !FIRST.includes(g.id))];
  const seen = new Set<string>();
  const out: [string, string][] = [];
  for (const g of groups) for (const s of g.units) if (allowed.has(s) && !seen.has(s)) { seen.add(s); out.push([s, `${s} · ${CONV_BY_SYM.get(s)!.name}`]); }
  return out;
})();

/** How many units a combined unit has: any whole number from 1. */
export const termCount = (v: unknown): number => {
  const n = Number(v);
  return Math.min(MAX_ITEMS, Math.max(1, Number.isFinite(n) ? Math.floor(n) || 1 : 2));
};

const prefixSym = (choice: string) => (choice === NONE || choice === AUTO ? '' : choice);

export interface TermDefault { prefix?: string; unit: string; exp: number }

/** What a unit starts as: m, then s per it (m/s), then kg, A, K … for any more. */
export const defaultTerm = (i: number): TermDefault => (i === 1 ? { unit: 'm', exp: 1 } : i === 2 ? { unit: 's', exp: -1 } : { unit: ['kg', 'A', 'K', 'mol', 'cd'][(i - 3) % 5], exp: 1 });

/** The three settings of each of the n terms. `tag` keeps two combined units of one module apart (the converter's From and To). */
export function termParams(tag: string, n: number, stem: string, defaults: (i: number) => TermDefault, auto: boolean): ParamDef[] {
  const list: ParamDef[] = [];
  for (let i = 1; i <= n; i++) {
    const d = defaults(i);
    list.push(sel(`${tag}pre${i}`, `${stem} ${i}: prefix`, d.prefix ?? NONE, prefixOptions(auto && i === 1),
      'The SI prefix of this unit, a power of ten placed in front of it: k + m is the kilometre. Units like ft, lb and psi take no prefix, so it’s ignored for them. “auto” (first unit only) picks the step of 1000 that keeps the amount between 1 and 999.'));
    list.push(sel(`${tag}unit${i}`, `${stem} ${i}: unit`, d.unit, UNIT_OPTIONS,
      'Any unit: metres, seconds, newtons, litres, miles … Units that already hold a power or a division (m², km/h) are made by combining the plain ones.'));
    list.push(num(`${tag}pow${i}`, `${stem} ${i}: power`, d.exp, -99, 99, 1,
      'A whole number: 1 multiplies by the unit, 2 squares it, 3 cubes it, and a negative number divides: −1 is “per”, −2 is “per squared”. 0 leaves the unit out.'));
  }
  return list;
}

/** The terms the settings hold now, with signals on the setting pins taken into account. `auto` is true when the first prefix is “auto”. */
export function readTerms(c: Ctx, tag: string, n: number): { terms: Term[]; auto: boolean } {
  const terms: Term[] = [];
  for (let i = 1; i <= n; i++) {
    const unit = c.str(`${tag}unit${i}`);
    const exp = Math.round(c.num(`${tag}pow${i}`));
    if (exp === 0 || !CONV_BY_SYM.has(unit)) continue;
    terms.push({ prefix: CONV_BY_SYM.get(unit)!.noPrefix ? '' : prefixSym(c.str(`${tag}pre${i}`)), unit, exp });
  }
  return { terms: mergeTerms(terms), auto: c.str(`${tag}pre1`) === AUTO };
}

/** The same, from the saved settings alone (for a module's chip before it runs). */
export function termsOf(p: Params, tag: string, n: number): Term[] {
  const terms: Term[] = [];
  for (let i = 1; i <= n; i++) {
    const unit = String(p[`${tag}unit${i}`]), exp = Math.round(Number(p[`${tag}pow${i}`]));
    if (exp === 0 || !CONV_BY_SYM.has(unit)) continue;
    terms.push({ prefix: CONV_BY_SYM.get(unit)!.noPrefix ? '' : prefixSym(String(p[`${tag}pre${i}`])), unit, exp });
  }
  return mergeTerms(terms);
}

/** Settings that hold these terms: the other way round from readTerms. */
export function termSettings(tag: string, terms: Term[], auto = false): Params {
  const out: Params = {};
  terms.forEach((t, i) => {
    out[`${tag}pre${i + 1}`] = i === 0 && auto ? AUTO : t.prefix || NONE;
    out[`${tag}unit${i + 1}`] = t.unit;
    out[`${tag}pow${i + 1}`] = t.exp;
  });
  return out;
}

/** Units that older versions held as a group of their own (Speed, Acceleration, Viscosity …): they are combined units now. */
export const LEGACY_GROUPS = new Set(['speed', 'acceleration', 'kinematic', 'dynamic', 'field', 'exposure']);

const LEGACY_TYPES = new Set(['qty-speed', 'qty-acceleration', 'qty-kinematic', 'qty-dynamic', 'qty-field', 'qty-exposure']);

/** The unit as an older version wrote it (a prefix choice and a unit), read as a combined unit; undefined when it can't be read. */
export function legacyTerms(prefix: unknown, unit: unknown): Term[] | undefined {
  const r = parseUnit(String(unit));
  if (!r.ok || !r.terms.length) return undefined;
  const p = typeof prefix === 'string' ? prefixSym(prefix) : '';
  if (!p) return r.terms;
  const shift = PREFIX_EXP[p];
  if (shift === undefined) return undefined;
  // Older Converter settings put their From/To prefix in front of the whole unit. Move that scale onto one
  // prefixable term (with its power accounted for), so e.g. k + km/h becomes Mm/h and k + ft/s becomes ft/ms.
  const index = r.terms.findIndex((t) => t.exp !== 0 && !CONV_BY_SYM.get(t.unit)?.noPrefix);
  if (index < 0) return r.terms;
  const term = r.terms[index];
  if (shift % term.exp !== 0) return undefined;
  const exponent = (PREFIX_EXP[term.prefix] ?? 0) + shift / term.exp;
  const combinedPrefix = Object.entries(PREFIX_EXP).find(([, value]) => value === exponent)?.[0];
  if (combinedPrefix === undefined) return undefined;
  return mergeTerms(r.terms.map((t, i) => i === index ? { ...t, prefix: combinedPrefix } : t));
}

/** A Speed, Acceleration, Kinematic or Dynamic viscosity, Magnetic field strength or Exposure module from an older program, as a Combined Quantity. */
export function upgradeLegacyNode<T extends Pick<NodeInst, 'type' | 'params'>>(n: T): T {
  if (!LEGACY_TYPES.has(n.type)) return n;
  const p = n.params ?? {};
  const terms = legacyTerms(p.prefix, p.unit) ?? [];
  return { ...n, type: 'qty-combined', params: { amount: p.amount, un: terms.length || 1, ...termSettings('', terms, p.prefix === AUTO) } };
}

/** The settings that turn a Unit Converter around: To becomes From and From becomes To, whatever the number of units in each. */
export function swapSettings(p: Params): Params {
  const fn = termCount(p.fn), tn = termCount(p.tn);
  const patch: Params = { fn: tn, tn: fn };
  for (let i = 1; i <= Math.max(fn, tn); i++) {
    for (const k of ['pre', 'unit', 'pow']) {
      patch[`f${k}${i}`] = p[`t${k}${i}`];
      patch[`t${k}${i}`] = p[`f${k}${i}`];
    }
    if (patch[`fpre${i}`] === AUTO) patch[`fpre${i}`] = NONE;
  }
  return patch;
}
