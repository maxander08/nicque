import { describe, expect, it } from 'vitest';
import { NesEditor } from './editor';
import { TIME_EDITOR } from './NesUI';
import { encodeRows, decodeRows } from './store';
import { migrateUnits, unit, id, num, op, isUnitNode } from './model';
import { toPlain, toLatex, toMathMLBody } from './convert';
import { spokenOf } from './timeunits';
import { analyseRow } from '../core/equation';
import { quantityRow } from '../core/qtynes';
import { readSpan } from '../core/qtyamount';
import { typeset } from './typeset';
import { toNumber } from '../core/decmath';

const typed = (s: string) => { const e = new NesEditor([], TIME_EDITOR); for (const ch of s) e.key({ key: ch }); return e; };
const tokens = (...t: string[]) => { const e = new NesEditor([], TIME_EDITOR); t.forEach((x) => e.token(x)); return e; };
const secondsOf = (e: NesEditor) => { const enc = encodeRows([e.state.root]); const a = readSpan(enc.text, enc.json); return a.ok ? toNumber(a.dec) : a.error; };

describe('units are a class of their own in NES', () => {
  it('a unit is not a variable: it has its own node type, text, LaTeX and MathML', () => {
    const row = [num('5'), op(' '), unit('kg')];
    expect(row[2].t).toBe('unit');
    expect(isUnitNode(row[2])).toBe(true);
    expect(isUnitNode(id('x'))).toBe(false);
    expect(toPlain(row)).toBe('5 kg');
    expect(toLatex(row)).toContain('\\mathrm{kg}');
    expect(toMathMLBody(row)).toContain('<mi mathvariant="normal">kg</mi>');
  });
  it('quantity text becomes number + unit symbols, powers of units keep the unit style', () => {
    expect(quantityRow('40min').map((n) => n.t)).toEqual(['num', 'op', 'unit']);
    expect(quantityRow('9.8m/s²').map((n) => n.t)).toEqual(['num', 'op', 'unit', 'op', 'pow']);
    expect(quantityRow('9.8m/s²').some((n) => n.t === 'pow' && isUnitNode(n))).toBe(true);
  });
  it('rows saved before the class existed (a styled id) are read as units', () => {
    const old = [num('5'), op(' '), { t: 'id', v: 'm', a: { b: 1, u: 1 } }];
    const m = migrateUnits(old);
    expect(m[2]).toEqual({ t: 'unit', v: 'm' });
    const enc = encodeRows([old]);
    expect(decodeRows(enc.text, enc.json)[0][2].t).toBe('unit');
    expect(migrateUnits([num('1')])).toEqual([num('1')]);
  });
  it('an equation does not calculate with a unit, and does not call it a mistake', () => {
    const info = analyseRow([num('5'), op(' '), unit('m')]);
    expect(info.kind).toBe('display');
  });
  it('is drawn apart from its number without a typed space', () => {
    const a = typeset([num('2'), unit('h')], 14).box.w;
    const b = typeset([num('2'), id('h')], 14).box.w;
    expect(a).toBeGreaterThan(b);
  });
});

describe('the Time editor', () => {
  it('reads 40min typed on the keyboard (it used to say “The equation ends too early”)', () => {
    const e = typed('40min');
    expect(e.state.root.map((n) => n.t)).toEqual(['num', 'unit']);
    expect(e.state.root[1].v).toBe('min');
    expect(secondsOf(e)).toBe(2400);
  });
  it('gathers letters into a unit only when the unit is complete, and keeps the caret', () => {
    const e = typed('2h40m');
    expect(e.state.root.map((n) => n.t)).toEqual(['num', 'unit', 'num', 'unit']);
    e.key({ key: 'i' });
    expect(e.state.root.map((n) => n.t)).toEqual(['num', 'unit', 'num', 'id', 'id']);
    e.key({ key: 'n' });
    expect(e.state.root.map((n) => n.t)).toEqual(['num', 'unit', 'num', 'unit']);
    expect(e.state.root[3].v).toBe('min');
    expect(e.state.caret.index).toBe(4);
    expect(secondsOf(e)).toBe(9600);
  });
  it('has keys that add a unit: +d, +hr, +min, +s, +ms …', () => {
    expect(secondsOf(tokens('2', 'unit:hr', '4', '0', 'unit:min'))).toBe(9600);
    expect(secondsOf(tokens('1', 'unit:d', '4', 'unit:hr'))).toBe(100800);
    expect(secondsOf(tokens('1', 'unit:wk'))).toBe(604800);
    expect(secondsOf(tokens('2', '5', '0', 'unit:ms'))).toBe(0.25);
    expect(secondsOf(tokens('9', '0', 'unit:s'))).toBe(90);
    // a key never gets merged with typed letters
    const e = tokens('1', 'unit:hr', '3', '0', 'unit:min');
    expect(e.state.root.map((n) => n.v)).toEqual(['1', 'hr', '30', 'min']);
  });
  it('still takes a plain number, a calculation and a clock', () => {
    expect(secondsOf(typed('90'))).toBe(90);
    expect(secondsOf(typed('3/4'))).toBe(0.75);
    expect(secondsOf(typed('1:30:00'))).toBe(5400);
  });
  it('says what is wrong in the words of a time', () => {
    const e = typed('4x');
    expect(secondsOf(e)).toMatch(/unit of time|isn’t a time/);
    expect(secondsOf(new NesEditor([], TIME_EDITOR))).toBe('Type a time, for example 2 h 40 min.');
  });
  it('ignores the space bar and a Backspace removes a whole unit', () => {
    const e = typed('2 h');
    expect(e.state.root.map((n) => n.t)).toEqual(['num', 'unit']);
    e.key({ key: 'Backspace' });
    expect(e.state.root.map((n) => n.t)).toEqual(['num']);
  });
  it('reads older saved text', () => {
    expect(readSpan('2h 40min')).toMatchObject({ ok: true });
    expect(spokenOf([num('2'), unit('h'), num('40'), unit('min')])).toBe('2h 40min');
  });
});
