// Exact unit scales for the Quantities modules, the Unit Converter and Combined Quantity. No engine, no UI.
//
// A unit's size is written in the unit tables as a JavaScript double (0.3048, 5 / 9, Math.PI / 180). A double cannot hold 1/3 or π, and
// 12 significant digits is where every conversion used to be cut off. Here every size is the exact number it stands for:
//
//   size = (an exact decimal, or the repeating decimal of a fraction) × π^k
//
//  * Sizes that are finite decimals (0.3048 m in a foot, 4.184 J in a calorie) are those decimals, digit for digit.
//  * Sizes that are fractions (5/9 for °F, 1852/3600 for a knot, 1/60 for a rpm) are held as the exact fraction, so 1 ÷ 3 × 3 is 1 again.
//  * Sizes that involve π (the degree of arc is π/180 rad) are worked out to QTY_PRECISION significant digits, rounded once, correctly.
//
// A size is found from its double: a double that was written as a short decimal reads back as that decimal; any other double is a
// quotient (or a multiple of π) of small whole numbers, and is recognised as that fraction. The few whose double holds more digits
// than the number really has (the parsec, the horsepower …) are written out in EXACT below.

import { approxDec, canon, fromNumber, parseDec, ratToDec, roundSignificant, type Dec } from './decimal';
import * as D from './decmath';
import { DEFAULT_PRECISION } from './decmath';

/** Significant digits kept for a conversion whose factor holds π (every other conversion is exact). */
export const QTY_PRECISION = DEFAULT_PRECISION;
const WORK = QTY_PRECISION + 14;

/** An exact size: a number times π to a whole power. */
export interface Size { k: Dec; pi: number }
export interface Scale extends Size { offset: Dec }

const dec = (s: string): Dec => { const r = parseDec(s); if (!r.ok) throw new Error(r.error); return r.dec; };

/**
 * Units whose size is not a short decimal or a quotient of small numbers in the tables. Written as an exact decimal or a fraction
 * 'n/d', with `pi` the power of π it is multiplied by. Anything not listed here is recovered from its double.
 */
const EXACT: Record<string, { v: string; pi?: number }> = {
  // 1 pc = 648000/π au, and the astronomical unit is 149 597 870 700 m.
  pc: { v: '96939420213600000', pi: -1 },
  // 1 hp = 550 ft·lbf/s, with the foot, the pound and standard gravity defined as exact decimals.
  hp: { v: '745.69987158227022' },
  // 1 ft·lbf = 0.3048 m × 0.45359237 kg × 9.80665 m/s², and a pound per square foot is a pound-force over 0.09290304 m².
  ftlbf: { v: '1.3558179483314004' }, 'ftlbf/s': { v: '1.3558179483314004' },
  psf: { v: '44482216152605/929030400000' },
  // The CGS electrostatic family: one statcoulomb is 1/(2.99792458 × 10⁹) coulomb.
  Fr: { v: '1/2997924580' }, statA: { v: '1/2997924580' },
  // The Avogadro constant is exactly 6.02214076 × 10²³ per mole; the enzyme unit is a micromole per minute.
  ent: { v: '1/602214076000000000000000' }, U: { v: '1/60000000' },
  // An arcsecond is π/648000 rad.
  arcsec: { v: '1/648000', pi: 1 },
};

const digitsOf = (v: number): number => {
  const m = /^(\d*)\.?(\d*)(?:e[+-]?\d+)?$/i.exec(String(Math.abs(v)));
  return m ? (m[1] + m[2]).replace(/^0+/, '').replace(/0+$/, '').length : 99;
};

/** The small fraction n/d (d up to maxDen) that a double was divided out of, or null. */
function smallFraction(v: number, maxDen = 2_000_000): { n: bigint; d: bigint } | null {
  if (!Number.isFinite(v) || v === 0) return null;
  const sign = v < 0 ? -1 : 1, x = Math.abs(v);
  let r = x, a = Math.floor(r);
  let hPrev = 1, hCur = a, kPrev = 0, kCur = 1;
  for (let i = 0; i < 40; i++) {
    if (hCur / kCur === x) return { n: BigInt(sign * hCur), d: BigInt(kCur) };
    const f = r - a;
    if (f === 0) break;
    r = 1 / f; a = Math.floor(r);
    const h = a * hCur + hPrev, k = a * kCur + kPrev;
    if (k > maxDen || h > Number.MAX_SAFE_INTEGER) return null;
    hPrev = hCur; hCur = h; kPrev = kCur; kCur = k;
  }
  return hCur / kCur === x ? { n: BigInt(sign * hCur), d: BigInt(kCur) } : null;
}

const cache = new Map<string, Size>();

/** Which sizes were taken from a double without being a short decimal, a fraction or a multiple of π (for the tests). */
export const unrecognised: string[] = [];

/** The exact size of a unit, from its symbol and the double the table gives for it. */
export function sizeOfFactor(sym: string, factor: number): Size {
  const key = `${sym}\u0000${factor}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let out: Size | undefined;
  const ex = EXACT[sym];
  if (ex) {
    const [n, d] = ex.v.split('/');
    out = { k: d ? ratToDec(BigInt(n), BigInt(d)) : dec(n), pi: ex.pi ?? 0 };
  } else if (digitsOf(factor) <= 15) out = { k: fromNumber(factor), pi: 0 };
  else {
    const f = smallFraction(factor);
    if (f) out = { k: ratToDec(f.n, f.d), pi: 0 };
    else {
      for (const pi of [1, -1, 2, -2]) {
        const g = smallFraction(factor / Math.PI ** pi, 1_000_000);
        if (g && Math.abs((Number(g.n) / Number(g.d)) * Math.PI ** pi - factor) <= Math.abs(factor) * 4e-16) { out = { k: ratToDec(g.n, g.d), pi }; break; }
      }
    }
  }
  if (!out) { unrecognised.push(sym); out = { k: fromNumber(factor), pi: 0 }; }
  cache.set(key, out);
  return out;
}

/** π to `sig` significant digits. */
export const piDec = (sig: number): Dec => canon(roundSignificant(D.pi(sig + 6), sig));

/** 10 to a whole power, exactly. */
export const pow10Dec = (e: number): Dec => ({ neg: false, digits: '1', scale: -e });

/**
 * A result that ends is exact, and so is one that repeats within MAX_PERIOD digits (5/9 is 0.5555…). A result that repeats over a longer
 * block than that (a pascal is 0.000145037737730209… psi, with a block of millions of digits) cannot be written out in any useful way,
 * so it is worked out to `sig` significant digits and rounded once, like a result that holds π.
 */
const MAX_PERIOD = 100;
const shortPeriod = new Map<string, boolean>();
export function boundPeriod(d: Dec, sig = QTY_PRECISION): Dec {
  if (!d.tail) return d;
  let ok = shortPeriod.get(d.tail.d);
  if (ok === undefined) {
    const den = BigInt(d.tail.d);
    ok = false;
    for (let i = 1, r = 1n; i <= MAX_PERIOD; i++) { r = (r * 10n) % den; if (r === 1n) { ok = true; break; } }
    if (shortPeriod.size > 256) shortPeriod.clear();
    shortPeriod.set(d.tail.d, ok);
  }
  return ok ? d : canon(roundSignificant(approxDec(d, sig + 12), sig));
}

/** x × π^k, rounded once to `sig` significant digits. */
function timesPi(x: Dec, k: number, sig: number): Dec {
  if (k === 0 || D.isZero(x)) return x;
  const m = D.pow(piDec(WORK), D.fromInt(Math.abs(k)), WORK);
  const xx = approxDec(x, WORK);
  const r = k > 0 ? D.mul(xx, m) : D.div(xx, m);
  return canon(roundSignificant(approxDec(r, sig + 12), sig));
}

/**
 * The offset of a temperature scale in kelvin. The tables give it as a double (273.15, 459.67 × 5/9, 273.15 − 7.5 × 40/21), so it is
 * recovered the same way: a short decimal, or a fraction.
 */
const EXACT_OFFSET: Record<string, string> = {
  // 0 °F is 459.67 °Ra, and one degree Rankine is 5/9 K.
  '°F': '45967/180',
  // 0 °Rø is 273.15 K − 7.5 × 40/21 K.
  '°Rø': '36241/140',
};
function offsetOf(sym: string, v: number): Dec {
  const ex = EXACT_OFFSET[sym];
  if (ex) { const [n, d] = ex.split('/'); return ratToDec(BigInt(n), BigInt(d)); }
  if (digitsOf(v) <= 15) return fromNumber(v);
  const f = smallFraction(v, 20_000_000);
  return f ? ratToDec(f.n, f.d) : fromNumber(v);
}

/** A scale for one unit with an SI prefix of `prefixExp` (a power of ten). */
export function unitScale(sym: string, factor: number, prefixExp = 0, offset?: number): Scale {
  const s = sizeOfFactor(sym, factor);
  return { k: D.mul(s.k, pow10Dec(prefixExp)), pi: s.pi, offset: offset ? offsetOf(sym, offset) : D.ZERO };
}

/** A size raised to a whole power (a unit in a combination): the sizes multiply, the powers of π add up. */
export function powSize(s: Size, e: number): Size {
  if (e === 0) return { k: D.ONE, pi: 0 };
  const k = D.pow(s.k, D.fromInt(Math.abs(e)));
  return { k: e > 0 ? k : D.div(D.ONE, k), pi: s.pi * e };
}
export const mulSize = (a: Size, b: Size): Size => ({ k: D.mul(a.k, b.k), pi: a.pi + b.pi });
export const ONE_SIZE: Size = { k: D.ONE, pi: 0 };

/** The value in the coherent SI unit of `amount` written in this scale. */
export function toBaseExact(amount: Dec, s: Scale, sig = QTY_PRECISION): Dec {
  return boundPeriod(D.add(timesPi(D.mul(amount, s.k), s.pi, sig), s.offset), sig);
}
/** The amount that, written in this scale, equals `base` in the coherent SI unit. */
export function fromBaseExact(base: Dec, s: Scale, sig = QTY_PRECISION): Dec {
  const r = D.div(D.sub(base, s.offset), s.k);
  // A π in the size comes back out. The answer is rounded a little short of what the base holds, so that going there and back lands on the amount you started with.
  return s.pi === 0 ? boundPeriod(r, sig) : timesPi(r, -s.pi, sig - 3);
}
