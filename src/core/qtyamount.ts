// The amount of a Quantities module is an NES expression: 2.5, 3/4, 6.022 × 10²³, √2, 25! … It is worked out on exact decimals (core/equation.ts,
// compileRow), so every digit typed is kept and every digit of the answer is too. This file reads that expression back into a number, and writes a
// number onto a module face: every digit when it fits, scientific notation (NES: 1 × 10³⁰) when it does not.
import { canon, formatDec, toPlain, type Dec } from './decimal';
import * as D from './decmath';
import { DecError } from './decmath';
import { analyseRow } from './equation';
import { parseDuration } from './duration';
import { spokenOf } from '../nes/timeunits';
import { decodeRows } from '../nes/store';
import { toPlain as rowPlain } from '../nes/convert';
import { isNesObject } from './nesobject';
import { fromPlain } from '../nes/convert';
import type { ParamDef } from './types';
import { txt } from './modules/kit';

export type Amount = { ok: true; dec: Dec } | { ok: false; error: string };

const BLANK = 'The amount is empty. Type a number or a calculation, like 2.5 or 3/4.';
const NOT_A_NUMBER = 'An amount is one number, not a matrix, a vector or a list.';

/** The two settings of an amount: the expression (text, as older projects keep it) and its hidden structure. `scalar` makes x and t unknown names. */
export const amountParams = (doc: string, def = '1', label = 'Amount', key = 'amount', o: { maxLength?: number; placeholder?: string } = {}): ParamDef[] => [
  { ...txt(key, label, def, doc, { maxLength: o.maxLength ?? 2000, placeholder: o.placeholder ?? '1' }), nesKey: `${key}Nes`, scalar: true, pinType: 'nes' } as ParamDef,
  { ...txt(`${key}Nes`, `${label} structure`, '', 'The structured form (NES) of the amount, kept next to the text so a saved project remembers fractions, powers and roots exactly. Only used while it agrees with the text.', { maxLength: 400000 }), hidden: true },
];

/** Works the amount expression out, exactly. */
export function readAmount(text: unknown, json?: unknown): Amount {
  const rows = decodeRows(String(text ?? ''), json).filter((r) => r.length > 0);
  if (!rows.length) return { ok: false, error: BLANK };
  if (rows.length > 1) return { ok: false, error: 'An amount is one expression: remove the extra lines.' };
  const info = analyseRow(rows[0], { vars: false });
  switch (info.kind) {
    case 'curve':
      try { return { ok: true, dec: canon(info.compiled.exact({ x: D.ZERO, t: D.ZERO })) }; } catch (e) {
        if (e instanceof DecError) return { ok: false, error: e.message };
        if (e instanceof RangeError) return { ok: false, error: 'That quantity is too large to hold.' };
        throw e;
      }
    case 'object': return { ok: false, error: NOT_A_NUMBER };
    case 'display': return { ok: false, error: info.note };
    case 'error': return { ok: false, error: info.error };
    default: return { ok: false, error: BLANK };
  }
}

/** A time typed the way you say it (2 h 40 min, 1:30:00) is not a calculation. Units are symbols of their own class in the Time editor, so a row that has units
 *  (or letters) is read as spoken text first; a row that is a plain number or a calculation (90, 3/4 × 60) is worked out as an amount. */
export function readSpan(text: unknown, json?: unknown): Amount {
  const rows = decodeRows(String(text ?? ''), json).filter((r) => r.length > 0);
  if (!rows.length) return { ok: false, error: 'Type a time, for example 2 h 40 min.' };
  if (rows.length > 1) return { ok: false, error: 'A time is one expression: remove the extra lines.' };
  const said = spokenOf(rows[0]);
  // The row first (units are symbols there); then the stored text as it is, which is how older projects and setting pins carry a time (“2h 40min”).
  const heard = [said, String(text ?? '').trim()].filter((t, i, all) => t && all.indexOf(t) === i).map((t) => parseDuration(t, 's'));
  const ok = heard.find((d) => d.ok);
  const spoken = (): Amount | null => { if (ok && ok.ok) { const x = D.toDec(ok.seconds); if (x) return { ok: true, dec: canon(x) }; } return null; };
  const wordy = rows[0].some((n) => n.t === 'unit' || n.t === 'id' || n.t === 'fn');
  const first = wordy ? spoken() : null;
  if (first) return first;
  const a = readAmount(text, json);
  if (a.ok) return a;
  if (wordy) { const bad = heard.find((d) => !d.ok); return { ok: false, error: bad && !bad.ok ? bad.error : 'That isn’t a time. Try 2 h 40 min, 90 s or 1:30:00.' }; }
  return spoken() ?? a;
}

export interface FaceNumber { text: string; /** Written in scientific notation. */ sci: boolean; /** Every digit of the number is in the text. */ exact: boolean }

/**
 * A number as a face writes it. Every digit when it fits in `fit` characters; otherwise scientific notation (1.5 × 10³⁰) with `digits` significant digits.
 * With `extremeOnly`, a number with many digits that is neither huge nor tiny (3.14159265358979323846) keeps all of them.
 */
export function faceNumber(d: Dec, fit = 12, o: { digits?: number; extremeOnly?: boolean } = {}): FaceNumber {
  const c = canon(d);
  const plain = toPlain(c);
  if (plain.length <= fit) return { text: plain, sci: false, exact: true };
  const f = formatDec(c, { mode: 'sci', n: o.digits ?? 7, rounding: 'nearest', trim: true, style: 'x10' });
  if (o.extremeOnly && Math.abs(f.exponent) < fit) return { text: plain, sci: false, exact: true };
  return { text: f.text, sci: true, exact: D.cmp(f.rounded, c) === 0 && !c.tail };
}

/** The first expression of an NES object that arrives on a pin (the NES output of an Equation, a Quantity …), worked out exactly. Null when the value is not an NES object. */
export function readNesObject(v: unknown): Amount | null {
  if (!isNesObject(v)) return null;
  const row = v.nes?.find((r) => r.length > 0) ?? v.exprs.map((e) => fromPlain(e).row).find((r) => r.length > 0);
  if (!row) return { ok: false, error: BLANK };
  const info = analyseRow(row, { vars: false });
  if (info.kind === 'curve') return readAmount(rowPlain(row), JSON.stringify({ nes: 1, rows: [row] }));
  return info.kind === 'error' ? { ok: false, error: info.error } : { ok: false, error: info.kind === 'display' ? info.note : NOT_A_NUMBER };
}
