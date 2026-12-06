// Quantities as NES. A quantity is still an amount and a unit in the unit engine (core/quantities.ts, core/combined.ts): this file only
// carries it across the pin as an NES object (what the quantity looks like, set as mathematics: 9.8 m/s², 5 N·m, 1.5 × 10³ m) and
// reads an NES object arriving on the Quantity pin back into the text the unit engine already understands. It never converts anything.
import { isNesObject, nesObject } from './nesobject';
import { toPlain } from '../nes/convert';
import { id, num, op, pow, type Row } from '../nes/model';
import type { EquationData } from './equation';

const SUP: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁻': '-', '⁺': '+' };
const SUPCH = '⁰¹²³⁴⁵⁶⁷⁸⁹⁻⁺';
const unsup = (s: string) => Array.from(s).map((c) => SUP[c] ?? c).join('');
const NUM = /^(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+|\s*×\s*10[⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+)?/i;
const EXP = new RegExp(`^(?:\\^\\(?([+-]?\\d+)\\)?|([${SUPCH}]+))`);

/** The exponent as a row: a minus sign and the digits. */
const expRow = (e: string): Row => (e.startsWith('-') ? [op('−'), num(e.slice(1))] : [num(e.replace(/^\+/, ''))]);

/** An amount and its units, written as text (1m/s², 9.8m·s⁻¹, 3.28084ft, 1.5e3 m, 2 × 10⁻³ N·m), as one NES expression: numbers as numbers, unit
 *  symbols as symbols, powers as real superscripts. Text that does not look like a quantity comes out as a run of symbols, never as an error. */
export function quantityRow(text: string): Row {
  const row: Row = [];
  let s = String(text ?? '').trim();
  let sawNumber = false;
  while (s.length) {
    const ws = /^\s+/.exec(s);
    if (ws) { if (row.length) row.push(op(' ')); s = s.slice(ws[0].length); continue; }
    const sign = /^[+-](?=\.?\d)/.exec(s);
    if (sign && !sawNumber) { row.push(op(sign[0] === '-' ? '−' : '+')); s = s.slice(1); continue; }
    const m = NUM.exec(s);
    if (m && (!row.length || row[row.length - 1].t === 'op')) {
      const t = m[0];
      const sci = /^(.*?)(?:e([+-]?\d+)|\s*×\s*10([⁻⁺⁰¹²³⁴⁵⁶⁷⁸⁹]+))$/i.exec(t);
      if (sci && (sci[2] !== undefined || sci[3] !== undefined)) {
        row.push(num(sci[1]), op('×'), pow([num('10')], expRow(unsup(sci[2] ?? sci[3])).length ? expRow(unsup(sci[2] ?? sci[3])) : [num('0')]));
      } else row.push(num(t));
      sawNumber = true; s = s.slice(t.length); continue;
    }
    const c = s[0];
    if (c === '·' || c === '⋅' || c === '*') { row.push(op('·')); s = s.slice(1); continue; }
    if (c === '/') { row.push(op('/')); s = s.slice(1); continue; }
    if (c === '(' || c === ')') { row.push(op(c)); s = s.slice(1); continue; }
    const e = EXP.exec(s);
    if (e && row.length) {
      const last = row[row.length - 1];
      const exp = e[1] ?? unsup(e[2]);
      row[row.length - 1] = pow([last], expRow(exp));
      s = s.slice(e[0].length); continue;
    }
    // a unit symbol: everything up to the next digit, operator, bracket, space or superscript (so °C, µm, Ω, % and kg are each one symbol)
    const u = new RegExp(`^[^\\d\\s·⋅*/()^${SUPCH}]+`).exec(s);
    if (u) { row.push(id(u[0])); s = s.slice(u[0].length); continue; }
    row.push(op(c)); s = s.slice(1);
  }
  return row;
}

/** A quantity (as the text the unit engine sends out) as an NES object, ready for a pin of type NES. */
export const quantityNes = (text: string): EquationData => nesObject([quantityRow(text)], [text]);

/** What the Quantity pin of a quantity module receives: text and numbers pass through; an NES object (a number, or a quantity written as mathematics)
 *  becomes the text of its first expression, which the unit engine reads as it reads typed text. A matrix or vector is left alone (it is no quantity). */
export function nesQuantityInput(v: unknown): unknown {
  if (!isNesObject(v)) return v;
  const row = v.nes?.[0];
  if (!row || !row.length) return v.exprs?.[0] ?? '';
  if (row.some((n) => n.t === 'matrix' || n.t === 'cases')) return v;
  return toPlain(row).replace(/\*/g, '·').replace(/\s+/g, '');
}
