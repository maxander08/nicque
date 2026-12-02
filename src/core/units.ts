// The Unit Converter and Combined Quantity share one table: core `UNITS`, the converter-specific conveniences in `EXTRA` (acres,
// bytes, km/h …) and every specialist unit of `NICHE_UNITS` (Réaumur and the other temperature scales, fathoms, grains, statvolts …),
// so each unit any Quantities module can offer can also be converted here and used as a term of a combined unit.
// Some everyday units (inches, pounds, °F, gallons …) occur in both `EXTRA` and `NICHE_UNITS`: the `EXTRA` entry is the one kept.
import { GROUPS, NICHE_UNITS, PREFIXES, PREFIX_EXP, QUANTITIES, UNITS, normalizeQuantityText, tidy, type Group } from './quantities';
import { parseDec, type Dec } from './decimal';
import { fromBaseExact, toBaseExact, unitScale, type Scale } from './exactqty';

export interface ConvUnit {
  sym: string;
  name: string;
  group: string;
  /** Size of one unit in the coherent SI unit of its group (the group's `base`). */
  factor: number;
  /** How far zero of this unit is above zero of the SI unit (the temperature scales). */
  offset?: number;
  /** Units such as ft or psi are not scaled by SI prefixes (nobody writes kft³); the prefix setting is ignored for them. */
  noPrefix?: boolean;
}

const X = (sym: string, name: string, group: string, factor: number, noPrefix = true, offset?: number): ConvUnit => ({ sym, name, group, factor, offset, noPrefix });

const EXTRA: ConvUnit[] = [
  X('in', 'inch', 'length', 0.0254), X('ft', 'foot', 'length', 0.3048), X('yd', 'yard', 'length', 0.9144), X('mi', 'mile', 'length', 1609.344),
  X('nmi', 'nautical mile', 'length', 1852), X('ly', 'light-year', 'length', 9460730472580800, false),
  X('lb', 'pound', 'mass', 0.45359237), X('oz', 'ounce', 'mass', 0.028349523125), X('st', 'stone', 'mass', 6.35029318),
  X('wk', 'week', 'time', 604800),
  X('°F', 'degree Fahrenheit', 'temperature', 5 / 9, true, (459.67 * 5) / 9),
  X('m³', 'cubic metre', 'volume', 1), X('gal', 'US gallon', 'volume', 0.003785411784), X('qt', 'US quart', 'volume', 9.46352946e-4),
  X('pt', 'US pint', 'volume', 4.73176473e-4), X('cup', 'US cup', 'volume', 2.365882365e-4), X('ft³', 'cubic foot', 'volume', 0.028316846592), X('in³', 'cubic inch', 'volume', 1.6387064e-5),
  X('m/s', 'metre per second', 'speed', 1, false), X('km/h', 'kilometre per hour', 'speed', 1 / 3.6), X('ft/s', 'foot per second', 'speed', 0.3048),
  X('psi', 'pound per square inch', 'pressure', 6894.757293168),
  X('kWh', 'kilowatt-hour', 'energy', 3.6e6), X('BTU', 'British thermal unit', 'energy', 1055.05585262),
  X('hp', 'horsepower (mechanical)', 'power', 745.69987158227022),
  X('lbf', 'pound-force', 'force', 4.4482216152605), X('kgf', 'kilogram-force', 'force', 9.80665),
  X('°', 'degree of arc', 'angle', Math.PI / 180), X('rev', 'revolution', 'angle', 2 * Math.PI),
  X('m²', 'square metre', 'area', 1), X('ha', 'hectare', 'area', 1e4), X('km²', 'square kilometre', 'area', 1e6), X('ac', 'acre', 'area', 4046.8564224),
  X('ft²', 'square foot', 'area', 0.09290304), X('in²', 'square inch', 'area', 6.4516e-4), X('yd²', 'square yard', 'area', 0.83612736), X('mi²', 'square mile', 'area', 2589988.110336),
  X('B', 'byte', 'data', 1, false), X('bit', 'bit', 'data', 0.125, false),
];

const NEW_GROUPS: (Group & { name: string })[] = [
  { id: 'area', base: 'm²', baseName: 'square metre', name: 'Area' },
  { id: 'data', base: 'B', baseName: 'byte', name: 'Digital information' },
];

/**
 * The niche units that take SI prefixes here: scientific, metric and CGS units, where a prefix is written in practice (mAh, kvar,
 * marcsec, mgon, kWh, mmH₂O …). Every other niche unit is customary, imperial or historical (°Ré, fathom, grain, kip …): like ft and
 * psi it takes no prefix, so the prefix setting is ignored for it. (Typed text such as 1kgf is still read: the prefix scales the unit.)
 */
const NICHE_PREFIXED = new Set([
  'shake', 'tP', 'ls', 'a₀', 'lP', 'me', 'Msun', 'Bi', 'statA', 'ent', 'gon', 'arcmin', 'arcsec', 'sp', 'rps', 'rad/s', 'gf', 'sn', 'mH₂O', 'at', 'Ba', 'pz',
  'Wh', 'Ha', 'Ry', 'toe', 'tTNT', 'cal/s', 'erg/s', 'VA', 'var', 'Ah', 'e', 'Fr', 'abC', 'statV', 'abV', 'abF', 'statF', 'abΩ', 'statΩ', 'RK', 'mho', 'abS',
  'statS', 'G₀', 'Vs', 'line', 'Φ₀', 'Wb/m²', 'gamma', 'abH', 'statH', 'cd·sr', 'ph', 'nx', 'Rd', 'dpm', 'dps', 'rd', 'erg/g', 'J/kg', 'U', 'mol/s',
]);
/** `NM` (nautical mile) is the spelling of `nmi` that survives a prefix; the converter lists the unit once, as `nmi`, and reads both. */
const ALIASES: Record<string, string> = { NM: 'nmi' };
const EXTRA_SYMS = new Set(EXTRA.map((u) => u.sym));
const CORE_SYMS = new Set(UNITS.map((u) => u.sym));
const NICHE: ConvUnit[] = NICHE_UNITS.filter((u) => !EXTRA_SYMS.has(u.sym) && !CORE_SYMS.has(u.sym) && !(u.sym in ALIASES)).map((u) => X(u.sym, u.name, u.group, u.factor, !NICHE_PREFIXED.has(u.sym), u.offset));

export const CONV_UNITS: ConvUnit[] = [...UNITS.map((u): ConvUnit => ({ ...u })), ...EXTRA, ...NICHE];
export const CONV_BY_SYM = new Map(CONV_UNITS.map((u) => [u.sym, u]));

export interface ConvGroup { id: string; name: string; base: string; baseName: string; units: string[] }

/** The unit that comes first and second in the choices: what a person reaches for before the exotic ones. */
const ORDER: Record<string, string[]> = {
  length: ['m', 'ft', 'in', 'yd', 'mi', 'nmi', 'au', 'ly', 'pc', 'Å'],
  mass: ['g', 'lb', 'oz', 'st', 't', 'u', 'Da'],
  time: ['s', 'min', 'h', 'd', 'wk', 'a'],
  temperature: ['°C', '°F', 'K'],
  volume: ['L', 'gal', 'qt', 'pt', 'cup', 'm³', 'ft³', 'in³'],
  speed: ['m/s', 'km/h', 'mph', 'kn', 'ft/s'],
  pressure: ['Pa', 'bar', 'atm', 'psi', 'Torr', 'mmHg'],
  energy: ['J', 'cal', 'kWh', 'BTU', 'eV', 'erg'],
  power: ['W', 'hp'],
  force: ['N', 'lbf', 'kgf', 'dyn'],
  angle: ['rad', '°', 'rev'],
  area: ['m²', 'ft²', 'in²', 'yd²', 'ac', 'ha', 'km²', 'mi²'],
  data: ['B', 'bit'],
};

const groupName = (id: string) => NEW_GROUPS.find((g) => g.id === id)?.name ?? QUANTITIES.find((q) => q.group === id)?.name ?? id;

export const CONV_GROUPS: ConvGroup[] = [...GROUPS, ...NEW_GROUPS].map((g) => {
  const all = CONV_UNITS.filter((u) => u.group === g.id).map((u) => u.sym);
  const first = (ORDER[g.id] ?? []).filter((s) => all.includes(s));
  return { id: g.id, name: groupName(g.id), base: g.base, baseName: g.baseName, units: [...first, ...all.filter((s) => !first.includes(s))] };
});
export const CONV_GROUP_BY_ID = new Map(CONV_GROUPS.map((g) => [g.id, g]));

// ---- conversion ------------------------------------------------------------------------------------------------------------

const POW = (e: number) => Number(`1e${e}`);
// The prefix setting is cleared before a unit that takes none is converted (`ignoresPrefix`); a prefix that is still there came from
// typed text (1kft), where it scales the unit exactly as it does in the Quantities modules.
const scale = (prefix: string) => POW(PREFIX_EXP[prefix] ?? 0);

/** The value of `amount` written with `prefix` and `sym`, in the coherent SI unit of the unit's group. */
export function cToBase(amount: number, prefix: string, sym: string): number {
  const u = CONV_BY_SYM.get(sym);
  return u ? amount * scale(prefix) * u.factor + (u.offset ?? 0) : NaN;
}
/** The amount that, written with `prefix` and `sym`, equals `base`. */
export function cFromBase(base: number, prefix: string, sym: string): number {
  const u = CONV_BY_SYM.get(sym);
  return u ? (base - (u.offset ?? 0)) / (scale(prefix) * u.factor) : NaN;
}
const scales = new Map<string, Scale>();
/** The exact scale of `prefix` + `sym` (see exactqty.ts), or null for a unit that does not exist. */
export function cScaleOf(prefix: string, sym: string): Scale | null {
  const key = `${prefix}\u0000${sym}`;
  let s = scales.get(key);
  if (!s) {
    const u = CONV_BY_SYM.get(sym);
    if (!u) return null;
    s = unitScale(u.sym, u.factor, PREFIX_EXP[prefix] ?? 0, u.offset);
    scales.set(key, s);
  }
  return s;
}
/** The same as cToBase, on exact decimals: no digit is lost. Null for an unknown unit. */
export function cToBaseDec(amount: Dec, prefix: string, sym: string): Dec | null {
  const s = cScaleOf(prefix, sym);
  return s ? toBaseExact(amount, s) : null;
}
/** The same as cFromBase, on exact decimals: no digit is lost. Null for an unknown unit. */
export function cFromBaseDec(base: Dec, prefix: string, sym: string): Dec | null {
  const s = cScaleOf(prefix, sym);
  return s ? fromBaseExact(base, s) : null;
}
/** Does this unit ignore the prefix setting? */
export const ignoresPrefix = (sym: string) => !!CONV_BY_SYM.get(sym)?.noPrefix;

// ---- reading text ------------------------------------------------------------------------------------------------------------

/** `amount` and `base` are doubles; `dec` and `baseDec` hold every digit. */
export interface ConvParsed { amount: number; dec: Dec; prefix: string; unit: string; group: string; base: number; baseDec: Dec }
export type ConvParse = { ok: true; amount: number; dec: Dec; q?: ConvParsed } | { ok: false; error: string };

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/;
const normalize = (s: string) => normalizeQuantityText(s).replace(/NM/g, 'nmi');

/** Read `<amount><unit>`. A spelling that fits two units (cd, au, min) is read as the one of `prefer`, the group being converted. */
export function parseConv(input: string, prefer: string): ConvParse {
  const m = NUMBER.exec(normalize(input).trim());
  if (!m) return { ok: false, error: `“${input.trim().slice(0, 24)}” isn’t a quantity. Write an amount followed by a unit, like 2.5km.` };
  const parsed = parseDec(m[1]);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const dec = parsed.dec, amount = Number(m[1]);
  const rest = m[2].trim();
  if (rest === '') return { ok: true, amount, dec };
  // A prefix on a unit that takes none (kft, kgf) is how the Quantities modules write such a unit, so it is a reading: it ranks after
  // the readings that need no such prefix, but a reading of the kind being converted (mft in a length converter) still ranks first.
  const cands: { prefix: string; unit: ConvUnit; loose: boolean }[] = [];
  for (const p of ['', ...PREFIXES.map((x) => x.sym)]) {
    if (!rest.startsWith(p)) continue;
    const u = CONV_BY_SYM.get(rest.slice(p.length));
    if (u) cands.push({ prefix: p, unit: u, loose: p !== '' && !!u.noPrefix });
  }
  if (!cands.length) return { ok: false, error: `“${rest.slice(0, 16)}” isn’t a known unit.` };
  cands.sort((a, b) => Number(b.unit.group === prefer) - Number(a.unit.group === prefer) || Number(a.loose) - Number(b.loose) || a.prefix.length - b.prefix.length);
  const { prefix, unit } = cands[0];
  return { ok: true, amount, dec, q: { amount, dec, prefix, unit: unit.sym, group: unit.group, base: cToBase(amount, prefix, unit.sym), baseDec: cToBaseDec(dec, prefix, unit.sym)! } };
}

export { tidy };
