// The identifier grammar and the explicit-multiplication rule, as every expression reader applies them.
import { describe, expect, it } from 'vitest';
import { compileExpr, compileRow, analyseRow, samplePlot } from './equation';
import { parse } from './algebra/parse';
import { show } from './algebra/print';
import { parseExpr } from './calcexpr';
import { fromPlain } from '../nes/convert';
import { id, num, op, group, fn } from '../nes/model';
import { isIdentifier, nameRunLength } from './ident';

const val = (src: string, env: Record<string, number> = {}, x = 0, t = 0): number => {
  const c = compileExpr(src);
  if (!c.ok) throw new Error(c.error);
  return c.fn({ x, t, env });
};
const err = (src: string): string => { const c = compileExpr(src); return c.ok ? '' : c.error; };

describe('identifiers: any well-formed name is a variable', () => {
  it('accepts y, z, ax, velocity, theta, myVariable, x1', () => {
    for (const n of ['y', 'z', 'ax', 'velocity', 'theta', 'myVariable', 'x1', 'x_1', 'Ax']) {
      expect(isIdentifier(n), n).toBe(true);
      const c = compileExpr(n);
      expect(c.ok, n).toBe(true);
      if (c.ok) expect(c.free).toEqual([n]);
    }
    expect(isIdentifier('2x')).toBe(false);
    expect(isIdentifier('a-b')).toBe(false);
  });
  it('keeps unresolved, invalid, unknown-function and malformed apart', () => {
    expect(compileExpr('y + 1')).toMatchObject({ ok: true, free: ['y'] });            // unresolved: stays symbolic
    expect(err('2 +')).toMatch(/ends too early/);                                    // invalid expression
    expect(err('foo(x)')).toMatch(/not a function/);                                 // unknown function
    expect(err('sin')).toMatch(/is a function/);                                     // a function without its brackets
    expect(err('3 $ 4')).toMatch(/Unexpected character/);                            // malformed
  });
  it('evaluates variables from the environment', () => {
    expect(val('y*2', { y: 4 })).toBe(8);
    expect(val('velocity + acceleration', { velocity: 3, acceleration: 4 })).toBe(7);
    expect(val('x*y + z', { y: 3, z: 1 }, 2)).toBe(7);
    expect(val('sin(x) + theta', { theta: 1 }, 0)).toBeCloseTo(1);
    expect(val('pi')).toBeCloseTo(Math.PI);
    expect(val('e')).toBeCloseTo(Math.E);
    expect(val('tau')).toBeCloseTo(Math.PI * 2);
    expect(val('phi')).toBeCloseTo(1.618033988749895);
  });
  it('respects identifier boundaries: x is never found inside ax or x1', () => {
    expect(val('ax', { ax: 5 }, 100)).toBe(5);
    expect(val('x1', { x1: 7 }, 100)).toBe(7);
    expect(val('a*x', { a: 5 }, 100)).toBe(500);
    expect(val('sinx', { sinx: 2 })).toBe(2);        // not a function merely because it starts like one
    expect(val('expo', { expo: 3 })).toBe(3);
    expect(compileExpr('ax*x')).toMatchObject({ ok: true, free: ['ax'], usesX: true });
  });
  it('an unresolved variable is a clear message, not a plotting crash', () => {
    const r = samplePlot({ kind: 'equation', exprs: ['a*x'], xMin: -1, xMax: 1, yMin: -1, yMax: 1, yAuto: true, samples: 20, t: 0 });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/“a” has no value yet/);
  });
});

describe('explicit multiplication', () => {
  it('reads a*x, a × x and a·x as products; ax as one name', () => {
    expect(val('a*x', { a: 3 }, 4)).toBe(12);
    expect(val('a × x', { a: 3 }, 4)).toBe(12);
    expect(val('a·x', { a: 3 }, 4)).toBe(12);
    expect(val('ax', { a: 3, ax: 9 }, 4)).toBe(9);
  });
  it('does not infer multiplication between names, brackets or after a name', () => {
    expect(err('a b')).toMatch(/Write the multiplication/);
    expect(err('x(x+1)')).toMatch(/not a function|Write the multiplication/);
    expect(err('(x+1)(x-1)')).toMatch(/Write the multiplication/);
    expect(err('x sin(x)')).toMatch(/Write the multiplication/);
    expect(err('2 3')).toMatch(/Write the multiplication/);
    expect(err('x/2x')).toMatch(/Write the multiplication/);
  });
  it('keeps the documented numeric-coefficient shorthand: a number before a name, function or bracket', () => {
    expect(val('2x', {}, 3)).toBe(6);
    expect(val('3sin(x)', {}, Math.PI / 2)).toBeCloseTo(3);
    expect(val('2(x+1)', {}, 3)).toBe(8);
    expect(val('2pi')).toBeCloseTo(Math.PI * 2);
    expect(val('2 a', { a: 4 })).toBe(8);
  });
  it('is correct in nested expressions, powers, fractions and function arguments', () => {
    expect(val('(a*x + 1)^2', { a: 2 }, 1)).toBe(9);
    expect(val('a*x^2', { a: 2 }, 3)).toBe(18);
    expect(val('(a*x)/(b*y)', { a: 6, b: 2, y: 3 }, 1)).toBe(1);
    expect(val('sin(a*x)', { a: 2 }, Math.PI / 4)).toBeCloseTo(1);
    expect(val('2^a*x', { a: 3 }, 2)).toBe(16);
    expect(val('a*b*c', { a: 2, b: 3, c: 4 })).toBe(24);
  });
});

describe('NES structure follows the same grammar', () => {
  it('letters that touch are one name (the editor stores them a node at a time)', () => {
    expect(nameRunLength([id('a'), id('x'), op('+'), id('b')], 0)).toBe(2);
    expect(nameRunLength([id('x'), num('1')], 0)).toBe(2);
    const c = compileRow([id('a'), id('x')]);
    expect(c).toMatchObject({ ok: true, free: ['ax'], usesX: false });
    const m = compileRow([id('a'), op('×'), id('x')]);
    expect(m).toMatchObject({ ok: true, free: ['a'], usesX: true });
    if (m.ok) expect(m.fn({ x: 5, t: 0, env: { a: 2 } })).toBe(10);
  });
  it('rows with touching atoms report the explicit-multiplication diagnostic', () => {
    const c = compileRow([group([id('x'), op('+'), num('1')]), group([id('x')])]);
    expect(c.ok).toBe(false);
    if (!c.ok) expect(c.error).toMatch(/Write the multiplication/);
    expect(compileRow([num('2'), id('x')]).ok).toBe(true);
    expect(compileRow([num('3'), fn('sin'), group([id('x')])]).ok).toBe(true);
  });
  it('text → structure → value agrees with the text reader', () => {
    for (const s of ['a*x', 'ax', 'velocity + acceleration', 'x*y + z', 'sin(x)*cos(y)']) {
      const row = fromPlain(s).row;
      const info = analyseRow(row);
      expect(info.kind, s).toBe('curve');
    }
    expect(fromPlain('a b').error).toMatch(/Write the multiplication/);
    expect(analyseRow(fromPlain('f(x) = 2x').row).kind).toBe('curve');
  });
});

describe('the engines share the grammar', () => {
  it('Algebra Engine: ax is one symbol, a*x is a product, adjacent names are an error', () => {
    expect(show(parse('ax'))).toBe('ax');
    expect(show(parse('a*x'))).toBe('a*x');
    expect(show(parse('2x'))).toBe('2*x');
    expect(show(parse('y + z'))).toBe('y + z');
    expect(() => parse('a b')).toThrow(/Write the multiplication/);
    expect(() => parse('x(x+1)')).toThrow(/Write the multiplication/);
    expect(() => parse('(x+1)(x-1)')).toThrow(/Write the multiplication/);
  });
  it('Calculus Engine: names are read whole; unresolved names have their own message', () => {
    const vs = new Set(['x', 't', 'a']);
    expect(() => parseExpr('ax', vs)).toThrow(/“ax” has no value yet/);
    expect(() => parseExpr('foo(x)', vs)).toThrow(/not a function/);
    expect(() => parseExpr('a b', vs)).toThrow(/Write the multiplication/);
    expect(parseExpr('a*x', vs)).toMatchObject({ k: 'bin', op: '*' });
    expect(parseExpr('2x', vs)).toMatchObject({ k: 'bin', op: '*' });
  });
});
