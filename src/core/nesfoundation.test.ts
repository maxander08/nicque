// The foundation of NES: one decision about what an expression is (analyseRow), exact evaluation of structure (compileRow), the Equation
// amount of the Quantities modules, scientific notation on their faces, unit style, and the NES Number Formatter.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import type { Graph, Params } from './types';
import { analyseRow, compileExpr, compileRow, samplePlot } from './equation';
import { fromPlain, toPlain } from '../nes/convert';
import { encodeRows } from '../nes/store';
import { big, cases, deriv, frac, group, id, lim, matrix, num, op, over, pow, root, type Row } from '../nes/model';
import { toPlain as decPlain, type Dec } from './decimal';
import * as D from './decmath';
import { quantityRow, quantitySubRow } from './qtynes';
import { faceNumber, readAmount, readSpan } from './qtyamount';
import { typeset } from '../nes/typeset';
import { isNesObject } from './nesobject';

const Z: Dec = D.ZERO;
function run(nodes: [string, string, Params?][], wires: [string, string, string, string][] = [], ms = 400) {
  let g: Graph = emptyGraph();
  nodes.forEach(([i, t, p], k) => (g = addNode(g, t, k * 300, 0, p ?? {}, undefined, i).graph));
  for (const [a, ap, b, bp] of wires) g = connect(g, a, ap, b, bp).graph;
  const e = new Engine(50);
  e.load(flatten(g));
  for (let t = 0; t < ms; t += 50) e.step();
  return e;
}
const val = (src: string, x = Z): string => {
  const c = compileRow(fromPlain(src).row);
  if (!c.ok) throw new Error(`${src}: ${c.error}`);
  return decPlain(c.exact({ x, t: Z }));
};
const withNes = (rows: Row[]): Params => ({ expr: encodeRows(rows).text, nes: encodeRows(rows).json });

describe('#1 one decision about what an expression is', () => {
  const vec = (cells: Row[]) => { const m = matrix(cells.length, 1, cells); m.a = { ...m.a, k: 'vec' }; return m; };

  it('a matrix, a vector, a bar and a piecewise definition are data, never a mistake', () => {
    const v = vec([[op('−'), num('1')], [num('2')], [num('1')]]);
    expect(analyseRow([v]).kind).toBe('object');
    expect(analyseRow([matrix(2, 2, [[num('1')], [num('2')], [num('3')], [num('4')]])]).kind).toBe('object');
    expect(analyseRow([over('vec', [id('v')])]).kind).toBe('object');
    expect(analyseRow([cases(2)]).kind).toBe('object');
    // the exact case from the bug report: a 3 × 1 column vector (−1, 2, 1) in an Equation node
    const e = run([['q', 'equation', withNes([[v]])]]);
    const n = e.nodes.get('q')!;
    expect(n.status.level).not.toBe('error');
    expect(n.status.message ?? '').not.toMatch(/Unexpected character/);
    expect(isNesObject(e.out('q', 'eq'))).toBe(true);
  });

  it('the vector also works when only its text arrives (an old project, a setting pin)', () => {
    const e = run([['q', 'equation', { expr: 'matrix(3x1: -1; 2; 1)' }]]);
    expect(e.nodes.get('q')!.status.level).not.toBe('error');
  });

  it('constructs that are drawn but not worked out are said so, in words, and are not syntax errors', () => {
    const sum = big('sum', [id('n')], [id('n'), op('='), num('1')], [num('10')]);
    for (const r of [[sum], [lim([id('x')], [num('0')], [id('x')])], [deriv('d', [id('x')], [id('x')])]]) {
      const info = analyseRow(r);
      expect(info.kind).toBe('display');
      if (info.kind === 'display') expect(info.note).toMatch(/drawn/);
    }
    const e = run([['q', 'equation', withNes([[sum]])]]);
    expect(e.nodes.get('q')!.status.level).not.toBe('error');
  });

  const GOOD = [
    'x', 'sin(x)', 'x^2 - 3x + 1', 'y = x^2', 'f(x) = 2x', '1/x', '(x+1)/(x-1)', 'sqrt(x^2+1)', 'abs(x)', 'e^(-x^2)', 'pi*x', 'tau', 'phi',
    '5!', '(x+1)!', '2^-x', '-x^2', '3x^2', '2(x+1)(x-1)', 'min(x, 2, 3)', 'atan2(x, 1)', 'log(x, 2)', 'ln(2)', 'sec(x)', 'csc(x)', 'cot(x)',
    'arctan(x)', 'x % 3', 'cbrt(27)', 'sqrt(2)', '1e5 + 2.5e-3', '0.5x', 'x/2/3', 'sin(x)^2 + cos(x)^2', 'hypot(3, 4)', 'clamp(x, 0, 1)', 'sign(x)',
  ];
  it('every ordinary expression is accepted, and none ever says “Unexpected character”', () => {
    for (const src of GOOD) {
      const info = analyseRow(fromPlain(src).row);
      expect(info.kind, `${src} → ${JSON.stringify(info)}`).toBe('curve');
    }
  });

  const BAD: [string, RegExp][] = [
    ['sin(x', /Expected/], ['2 +', /ends too early/], ['foo(x)', /Unknown name/], ['3 y', /Unknown name/], ['sin(1, 2)', /takes 1 argument/],
    ['x^2 = 4', /equation or inequality/], ['1 +* 2', /Unexpected/],
  ];
  it('real mistakes get a message that names the problem', () => {
    for (const [src, re] of BAD) {
      const info = analyseRow(fromPlain(src).row);
      expect(info.kind, src).toBe('error');
      if (info.kind === 'error') { expect(info.error, src).toMatch(re); expect(info.error).not.toMatch(/Unexpected character/); }
    }
  });

  it('empty boxes are named', () => {
    expect(analyseRow([frac([], [num('2')])])).toMatchObject({ kind: 'error', error: expect.stringMatching(/fraction/) });
    expect(analyseRow([pow([id('x')], [])])).toMatchObject({ kind: 'error', error: expect.stringMatching(/power/) });
    expect(analyseRow([root([])])).toMatchObject({ kind: 'error', error: expect.stringMatching(/root/) });
    expect(analyseRow([group([])])).toMatchObject({ kind: 'error', error: expect.stringMatching(/brackets/) });
    expect(analyseRow([])).toEqual({ kind: 'empty' });
  });

  it('the Equation node agrees with the inspector: same row, same answer', () => {
    for (const src of [...GOOD, ...BAD.map((b) => b[0])]) {
      const row = fromPlain(src).row;
      const info = analyseRow(row);
      const e = run([['q', 'equation', withNes([row])]], [], 100);
      expect(e.nodes.get('q')!.status.level === 'error', src).toBe(info.kind === 'error');
    }
  });

  it('the plot reads the structure too (a factorial no longer breaks the text reader)', () => {
    const eq = { kind: 'nes' as const, exprs: ['5!'], nes: [fromPlain('5!').row], xMin: 0, xMax: 1, yMin: 0, yMax: 1, yAuto: true, samples: 20, t: 0 };
    expect(samplePlot(eq).ok).toBe(true);
    expect(compileExpr('5!').ok).toBe(true);
    expect(samplePlot({ ...eq, exprs: ['sin(x'], nes: [fromPlain('sin(x').row] }).ok).toBe(false);
  });
});

describe('#7 exact, arbitrary precision', () => {
  it('integers, decimals and exponents keep every digit', () => {
    expect(val('0.1 + 0.2')).toBe('0.3');
    expect(val('2^200')).toBe('1606938044258990275541962092341162602522202993782792835301376');
    expect(val('123456789012345678901234567890.123456789 + 1')).toBe('123456789012345678901234567891.123456789');
    expect(val('1e30 + 1')).toBe('1000000000000000000000000000001');
    expect(val('12345678901234567890 * 98765432109876543210')).toBe('1219326311370217952237463801111263526900');
  });
  it('factorials are exact integers', () => {
    expect(val('25!')).toBe('15511210043330985984000000');
    expect(val('100!').length).toBe(158);
    expect(val('0!')).toBe('1');
  });
  it('a fraction that never ends is held exactly, not rounded', () => {
    expect(val('1/3')).toBe('0.33333...');
    expect(val('1/3 * 3')).toBe('1');
    expect(val('1/7 + 6/7')).toBe('1');
  });
  it('functions are worked out to 50 significant digits', () => {
    expect(val('sqrt(2)')).toMatch(/^1\.4142135623730950488016887242096980785696718753769/);
    expect(val('pi')).toMatch(/^3\.1415926535897932384626433832795028841971693993751/);
    expect(val('exp(1)')).toMatch(/^2\.7182818284590452353602874713526624977572470937/);
    expect(val('x^2', { neg: false, digits: '3', scale: 0 })).toBe('9');
  });
  it('a factorial of a fraction is refused, in words', () => {
    const c = compileRow(fromPlain('(1/2)!').row);
    expect(c.ok).toBe(true);
    if (c.ok) expect(() => c.exact({ x: Z, t: Z })).toThrow(/whole number/);
  });
});

describe('#3 the amount of a Quantities module is an NES equation', () => {
  it('works fractions, powers, roots and constants out exactly', () => {
    const a = readAmount('1/4');
    expect(a.ok && decPlain(a.dec)).toBe('0.25');
    const p = readAmount('2^10');
    expect(p.ok && decPlain(p.dec)).toBe('1024');
    const g = readAmount('6.02214076e23');
    expect(g.ok && decPlain(g.dec)).toBe('602214076000000000000000');
    expect(readAmount('sqrt(16)').ok).toBe(true);
  });
  it('says what is wrong with an amount', () => {
    expect(readAmount('')).toMatchObject({ ok: false });
    expect(readAmount('x + 1')).toMatchObject({ ok: false, error: expect.stringMatching(/Unknown name/) });
    expect(readAmount('1/0')).toMatchObject({ ok: false });
    expect(readAmount('sin(')).toMatchObject({ ok: false });
    const v = matrix(2, 1, [[num('1')], [num('2')]]);
    expect(readAmount(encodeRows([[v]]).text, encodeRows([[v]]).json)).toMatchObject({ ok: false, error: expect.stringMatching(/one number/) });
  });
  it('every Quantities module takes it', () => {
    const e = run([['l', 'qty-length', { amount: '3/4', prefix: 'k', unit: 'm' }], ['m', 'qty-mass', { amount: '2^10', unit: 'g' }], ['c', 'qty-combined', { amount: '9.8*2' }]]);
    expect(e.out('l', 'quantity')).toBe('0.75km');
    expect(e.out('m', 'quantity')).toBe('1024kg'); // Mass defaults to the coherent SI prefix, kilogram
    expect(e.out('c', 'amount')).toBe(19.6);
    expect(isNesObject(e.out('l', 'nes'))).toBe(true);
  });
  it('an old project (a number as the amount) keeps its meaning', () => {
    const e = run([['l', 'qty-length', { amount: 2.5, prefix: 'k', unit: 'm' }]]);
    expect(e.out('l', 'quantity')).toBe('2.5km');
  });
  it('a calculation that is wrong fails the module with a message, not the program', () => {
    const e = run([['l', 'qty-length', { amount: '1 +' }]]);
    expect(e.nodes.get('l')!.status.level).toBe('error');
    expect(e.nodes.get('l')!.status.message).toMatch(/ends too early/);
  });
  it('the amount can arrive on its setting pin as a number or as an NES object', () => {
    const e = run(
      [['c', 'constant', { value: '7' }], ['f', 'qty-frequency', { prefix: 'M', unit: 'Hz' }], ['q', 'equation', { expr: '3^2' }], ['g', 'qty-frequency', { prefix: 'k', unit: 'Hz' }]],
      [['c', 'out', 'f', 'p:amount'], ['q', 'yn', 'g', 'p:amount']],
    );
    expect(e.out('f', 'quantity')).toBe('7MHz');
    expect(e.out('g', 'quantity')).toBe('9kHz');
  });
  it('Time still takes a duration you say, and also a calculation', () => {
    const s = readSpan('2h 40min');
    expect(s.ok && decPlain(s.dec)).toBe('9600');
    const c = readSpan('90*60');
    expect(c.ok && decPlain(c.dec)).toBe('5400');
    const e = run([['t', 'qty-time', { span: '1h30m' }]]);
    expect(e.out('t', 'base')).toBe(5400);
  });
});

describe('#4 scientific notation instead of “…”', () => {
  const view = (e: Engine, i: string) => e.nodes.get(i)!.viewData as { text: string; sub: string };
  it('Quetta (10³⁰) with a prefix is written as NES scientific notation under the amount', () => {
    const e = run([['i', 'qty-luminous', { amount: '1', prefix: 'Q', unit: 'cd' }]]);
    expect(e.nodes.get('i')!.status.level).not.toBe('error');
    expect(view(e, 'i').text).toBe('1Qcd');
    expect(view(e, 'i').sub).toBe('= 1 × 10³⁰ cd');
    const row = quantitySubRow(view(e, 'i').sub)!;
    expect(row.map((n) => n.t)).toEqual(['op', 'num', 'op', 'pow', 'op', 'id']);
    expect(e.out('i', 'quantity')).toBe('1Qcd'); // the text output is unchanged
  });
  it('with no prefix, the unit’s name is shown instead', () => {
    const e = run([['i', 'qty-luminous', { amount: '1e30', prefix: 'none', unit: 'cd' }]]);
    expect(view(e, 'i').sub).toBe('candela');
  });
  it('small numbers and long ones go scientific, and a number that is only long keeps its digits', () => {
    expect(faceNumber(D.fromInt(5)).text).toBe('5');
    const q = readAmount('1/1000000000000');
    expect(q.ok && faceNumber(q.dec, 12, { digits: 6 }).text).toBe('1 × 10⁻¹²');
    const pi = readAmount('3.14159265358979323846');
    expect(pi.ok && faceNumber(pi.dec, 16, { extremeOnly: true }).sci).toBe(false);
    const huge = readAmount('1.5e40');
    expect(huge.ok && faceNumber(huge.dec, 16, { extremeOnly: true }).text).toBe('1.5 × 10⁴⁰');
  });
  it('a rounded value says ≈', () => {
    const e = run([['i', 'qty-luminous', { amount: '1/3', prefix: 'Q', unit: 'cd' }]]);
    expect(view(e, 'i').sub.startsWith('≈')).toBe(true);
  });
});

describe('#2 units are set apart and set bold', () => {
  it('a space separates the amount from its unit, and the unit symbol is a unit node', () => {
    const row = quantityRow('1mol');
    expect(row.map((n) => n.t)).toEqual(['num', 'op', 'id']);
    expect(row[1].v).toBe(' ');
    expect(row[2].a).toMatchObject({ b: 1, u: 1 });
    expect(quantityRow('10min 51s').map((n) => n.v)).toEqual(['10', ' ', 'min', ' ', '51', ' ', 's']);
    expect(quantityRow('9.8m/s²').some((n) => n.t === 'pow' && n.a?.u === 1)).toBe(true);
    expect(quantityRow('1.5 × 10³m').map((n) => n.t)).toEqual(['num', 'op', 'pow', 'op', 'id']);
  });
  it('the typesetter marks a unit’s text bold and as a unit (and its exponent), and nothing else', () => {
    const items = typeset(quantityRow('5m²/s'), 20).box.items.filter((i) => i.k === 't') as { s: string; b?: boolean; u?: boolean }[];
    const unit = items.filter((i) => i.u);
    expect(unit.length).toBeGreaterThan(0);
    expect(unit.every((i) => i.b)).toBe(true);
    expect(unit.map((i) => i.s).join('')).toContain('m');
    expect(items.find((i) => i.s.includes('5'))!.u).toBeUndefined();
  });
  it('a number that never ends keeps its dots out of the unit', () => {
    expect(quantityRow('0.33333...m').map((n) => n.v)).toEqual(['0.33333', '…', ' ', 'm']);
  });
});

describe('#5 the Number Formatter speaks NES', () => {
  it('its Value is an equation, worked out exactly', () => {
    const e = run([['f', 'actor-numfmt', { value: '1/3', mode: 'places', n: 5 }]]);
    expect(e.out('f', 'text')).toBe('0.33333');
    const g = run([['f', 'actor-numfmt', { value: '2^100', mode: 'plain' }]]);
    expect(g.out('f', 'text')).toBe('1267650600228229401496703205376');
  });
  it('it takes an NES object on the Number pin', () => {
    const e = run([['q', 'equation', { expr: 'sqrt(2)' }], ['f', 'actor-numfmt', { mode: 'places', n: 10 }]], [['q', 'yn', 'f', 'in']]);
    expect(e.out('f', 'text')).toBe('1.4142135624');
  });
  it('it sends the formatted number out as an NES object, a power of ten as a real power', () => {
    const e = run([['f', 'actor-numfmt', { value: '123456', mode: 'sci', n: 3, style: 'e' }]]);
    expect(e.out('f', 'text')).toBe('1.23e+5');
    const nes = e.out('f', 'nes') as { nes: Row[] };
    expect(isNesObject(nes)).toBe(true);
    expect(nes.nes[0].map((n) => n.t)).toEqual(['num', 'op', 'pow']);
    expect(toPlain(nes.nes[0])).toBe('1.23*10^5');
  });
  it('a value that is not a number says so', () => {
    const e = run([['f', 'actor-numfmt', { value: 'abc' }]]);
    expect(e.nodes.get('f')!.status.level).toBe('error');
  });
});

describe('#6 the Unit Converter stays exact', () => {
  it('a huge amount comes out with every digit, never in scientific notation', () => {
    const e = run([['u', 'actor-unitconv', { group: 'length', amount: 1, from: 'm', fromPrefix: 'Q', to: 'm', toPrefix: 'none' }]]);
    expect(e.nodes.get('u')!.status.level).not.toBe('error');
    expect(e.out('u', 'quantity')).toBe('1000000000000000000000000000000m');
    expect((e.nodes.get('u')!.viewData as { text: string }).text).toBe('1000000000000000000000000000000m');
  });
  it('a decimal factor converts without losing a digit', () => {
    const e = run([['u', 'actor-unitconv', { group: 'length', amount: 1, from: 'ft', to: 'm', toPrefix: 'none' }]]);
    expect(e.out('u', 'quantity')).toBe('0.3048m');
  });
});
