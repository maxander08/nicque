// The Equation node's y(x) is exact: every digit of x and of the answer is kept.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import type { Graph, Params } from './types';
import { compileExpr, FUNCTION_NAMES } from './equation';
import { isDec, parseDec, toNumber, toPlain, type Dec } from './decimal';

const D = (s: string): Dec => { const r = parseDec(s); if (!r.ok) throw new Error(r.error); return r.dec; };
function exact(expr: string, x = '0', t = '0'): string {
  const c = compileExpr(expr);
  if (!c.ok) throw new Error(c.error);
  return toPlain(c.exact({ x: D(x), t: D(t) }));
}
function run(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50); e.load(flatten(g)); e.runFor(100);
  return e;
}

describe('exact y(x)', () => {
  it('keeps every digit of the arithmetic', () => {
    expect(exact('0.1 + 0.2')).toBe('0.3');
    expect(exact('x * 3', '0.333333333333333333333333333333')).toBe('0.999999999999999999999999999999');
    expect(exact('1/3*3')).toBe('1');
    expect(exact('1/3')).toBe('0.33333...');
    expect(exact('x^2', '123456789.123456789')).toBe('15241578780673678.515622620750190521');
    expect(exact('2^100')).toBe('1267650600228229401496703205376');
    expect(exact('2^-3')).toBe('0.125');
    expect(exact('7 % 3')).toBe('1');
    expect(exact('-7 % 3')).toBe('2');
    expect(exact('x', '1e40')).toBe('1' + '0'.repeat(40));
  });
  it('works the endless functions out to 50 significant digits, rounded once', () => {
    expect(exact('sqrt(2)')).toBe('1.4142135623730950488016887242096980785696718753769');
    expect(exact('sqrt(16)')).toBe('4');
    expect(exact('pi')).toBe('3.1415926535897932384626433832795028841971693993751');
    expect(exact('e')).toBe('2.7182818284590452353602874713526624977572470937');
    expect(exact('exp(1)')).toBe(exact('e'));
    expect(exact('sin(pi/6)')).toBe('0.5');
    expect(exact('4*atan(1)').startsWith('3.14159265358979323846264338327950288419716939937')).toBe(true);
    expect(exact('ln(e)')).toBe('1');
    expect(exact('log10(1000)')).toBe('3');
    expect(exact('log2(1024)')).toBe('10');
    expect(exact('cbrt(27)')).toBe('3');
    expect(exact('cbrt(-8)')).toBe('-2');
    expect(exact('hypot(3, 4)')).toBe('5');
    expect(exact('phi')).toBe('1.6180339887498948482045868343656381177203091798058');
  });
  it('gives the exact value of the simple functions', () => {
    expect(exact('floor(x)', '-2.5')).toBe('-3');
    expect(exact('round(x)', '2.5')).toBe('3');
    expect(exact('ceil(x)', '2.0000000000000000000000001')).toBe('3');
    expect(exact('trunc(x)', '-2.9')).toBe('-2');
    expect(exact('abs(x)', '-0.1')).toBe('0.1');
    expect(exact('sign(x)', '-9')).toBe('-1');
    expect(exact('fract(x)', '2.75')).toBe('0.75');
    expect(exact('min(3, 1, 2)')).toBe('1');
    expect(exact('max(3, 1, 2)')).toBe('3');
    expect(exact('clamp(x, 0, 1)', '5')).toBe('1');
    expect(exact('step(1, x)', '1')).toBe('1');
    expect(exact('saw(x)', '0.25')).toBe('-0.5');
    expect(exact('tri(x)', '0.25')).toBe('0');
    expect(exact('sqr(x)', '0.75')).toBe('-1');
    expect(exact('square(x)', '1.5')).toBe('2.25');
    expect(exact('t * 2', '0', '1.5')).toBe('3');
  });
  it('agrees with the double evaluation of every function, to within a double', () => {
    const exprs = ['sqrt(x)', 'sin(x)', 'cos(x)', 'tan(x)', 'tanh(x)', 'exp(x)', 'ln(x)', 'log(x)', 'asin(x/16)', 'acos(x/16)', 'atan(x)', 'atan2(x, 2)', 'atan2(-x, -2)', 'sinh(x)', 'cosh(x)', 'log10(x)', 'log2(x)', 'cbrt(x)', 'x^1.5', 'pow(x, 0.5)', 'sin(x)^2 + cos(x)^2', 'atan(1/x)', 'atan(x*100)', 'atan(x/100)'];
    for (const ex of exprs) for (const x of ['0.5', '1', '1.7', '3.25', '12.5']) {
      const c = compileExpr(ex);
      if (!c.ok) throw new Error(`${ex}: ${c.error}`);
      const want = c.fn({ x: Number(x), t: 0 });
      const got = toNumber(c.exact({ x: D(x), t: D('0') }));
      expect(Math.abs(got - want) <= 1e-12 * Math.max(1, Math.abs(want)), `${ex} at ${x}: ${got} vs ${want}`).toBe(true);
    }
    // every function the node offers has an exact version
    for (const name of FUNCTION_NAMES) {
      const args = ['atan2', 'pow', 'mod', 'step'].includes(name) ? '2, 3' : name === 'clamp' ? '2, 1, 3' : '0.5';
      const c = compileExpr(`${name}(${args})`);
      expect(c.ok, name).toBe(true);
      if (c.ok) expect(() => c.exact({ x: D('0'), t: D('0') }), name).not.toThrow();
    }
  });
  it('says there is no answer where there is none', () => {
    for (const ex of ['1/0', 'sqrt(-1)', 'ln(0)', 'asin(2)', '0^-1']) {
      const c = compileExpr(ex);
      if (!c.ok) throw new Error(c.error);
      expect(() => c.exact({ x: D('0'), t: D('0') }), ex).toThrow();
    }
  });
  it('rounds the answer of the asymptotic functions correctly at large and small arguments', () => {
    expect(exact('atan(x)', '1e30')).toBe('1.5707963267948966192313216916387514420985846996876'); // π/2 − 1e-30, to 50 digits
    expect(exact('atan(x)', '1e-30')).toBe('0.000000000000000000000000000001');
  });
});

describe('the Equation node', () => {
  it('sends out y(x) with every digit', () => {
    const e = run([['q', 'equation', { expr: 'sqrt(x)', x: '2' }]]);
    const y = e.out('q', 'y');
    expect(isDec(y) && toPlain(y)).toBe('1.4142135623730950488016887242096980785696718753769');
  });
  it('takes an X with any number of digits', () => {
    const e = run([['c', 'constant', { value: '0.1234567890123456789' }], ['q', 'equation', { expr: 'x + 1' }]], [['c', 'out', 'q', 'p:var.x']]);
    const y = e.out('q', 'y');
    expect(isDec(y) && toPlain(y)).toBe('1.1234567890123456789');
  });
  it('sends out a plain number when a double holds the answer', () => {
    const e = run([['q', 'equation', { expr: 'x * 2', x: '1.5' }]]);
    expect(e.out('q', 'y')).toBe(3);
  });
  it('warns, and sends nothing, when there is no answer', () => {
    const e = run([['q', 'equation', { expr: '1/x', x: '0' }]]);
    expect(e.out('q', 'y')).toBeUndefined();
    expect(e.nodes.get('q')!.status).toMatchObject({ level: 'warn' });
  });
});
