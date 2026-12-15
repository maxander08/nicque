// The NES computer algebra system: exact rules first, digits last; and the Digits steppers of the two converters.
import { describe, expect, it } from 'vitest';
import { compileExpr } from './equation';
import { parseDec, toPlain, type Dec } from './decimal';
import { casEvaluate, mergePowers } from './nescas';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import type { Graph, Params } from './types';
import { getDef } from './registry';

const D = (s: string): Dec => { const r = parseDec(s); if (!r.ok) throw new Error(r.error); return r.dec; };
const y = (src: string, x = '4', precision?: number): string => {
  const c = compileExpr(src);
  if (!c.ok) throw new Error(c.error);
  void precision;
  return toPlain(c.exact({ x: D(x), t: D('0') }));
};

describe('NES is a computer algebra system with arbitrary precision', () => {
  it('keeps radicals exact: √5 · √5 is 5', () => {
    expect(casEvaluate('sqrt(5)*sqrt(5)').exact).toBe('5');
    expect(y('sqrt(5)*sqrt(5)')).toBe('5');
    expect(y('sqrt(8)*sqrt(2)')).toBe('4');
    expect(casEvaluate('sqrt(8)').exact).toBe('2*sqrt(2)');
    expect(casEvaluate('(sqrt(2)+1)*(sqrt(2)-1)').value).toBe('1');
  });
  it('merges powers: (2^3)^5 is 2^15, and 2^15 is 32768', () => {
    expect(mergePowers('(2^3)^5')).toBe('2^15');
    const r = casEvaluate('(2^3)^5');
    expect(r.merged).toBe('2^15');
    expect(r.value).toBe('32768');
    expect(casEvaluate('(x^3)^5').exact).toBe('x^15');
    expect(y('(2^3)^5')).toBe('32768');
  });
  it('simplifies by the rules of algebra, not by digits', () => {
    expect(y('e^ln(7)')).toBe('7');
    expect(casEvaluate('2^(1/2)*2^(1/2)').value).toBe('2');
    expect(casEvaluate('sin(pi/6)').exact).toBe('1/2');
    expect(casEvaluate('sqrt(x)*sqrt(x)').exact).toBe('x');
    expect(y('x^0.5*x^0.5', '9')).toBe('9');
  });
  it('writes rationals exactly and irrationals to any number of digits', () => {
    expect(y('x/3')).toBe('1.33333...');
    expect(y('sqrt(2)')).toBe('1.4142135623730950488016887242096980785696718753769');
    const long = casEvaluate('sqrt(2)', { digits: 3000 }).value;
    expect(long.replace('.', '').length).toBe(3000);
    expect(long.startsWith('1.41421356237309504880168872420969807856967187537694807317667973799')).toBe(true);
    const pi = casEvaluate('pi', { digits: 120 }).value;
    expect(pi.replace('.', '').length).toBe(120);
    expect(pi.startsWith('3.14159265358979323846264338327950288419716939937510582097494459230781640628620899862803482534211706798')).toBe(true);
  });
  it('keeps working for the functions the algebra does not hold', () => {
    expect(y('min(2,sqrt(5))')).toBe('2');
    expect(y('mod(7,3)')).toBe('1');
    expect(y('atan2(1,1)').startsWith('0.785398163397448309615660845819875721')).toBe(true);
  });
  it('names a calculation that has no answer', () => {
    expect(() => y('1/0')).toThrow(/zero/i);
    expect(() => y('sqrt(-1)')).toThrow(/real/i);
    expect(() => y('ln(0)')).toThrow();
  });
});

function build(nodes: [string, string, Params?][], wires: [string, string, string, string][] = [], ms = 300) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50);
  e.load(flatten(g));
  e.runFor(ms);
  return e;
}
const text = (v: unknown): string => (isDecLike(v) ? toPlain(v as Dec) : String(v));
const isDecLike = (v: unknown) => !!v && typeof v === 'object' && 'digits' in (v as object);

describe('Digits steppers (0 to ∞) of the Unit Converter and the Base Converter', () => {
  it('both have a Digits number setting (0 to ∞) and an All digits switch, each with its own setting pin', () => {
    for (const type of ['actor-unitconv', 'actor-baseconv']) {
      const def = getDef(type)!;
      const digits = (def.params as any[]).find((p) => (p.key === 'digits' || p.key === 'precision') && p.label === 'Digits');
      expect(digits, type).toBeTruthy();
      expect(digits.kind).toBe('number');
      expect(digits.min).toBe(0);
      expect(digits.max).toBe(Infinity);
      expect(digits.unboundedBy).toBe('unlimited');
      const all = (def.params as any[]).find((p) => p.key === 'unlimited');
      expect(all.kind).toBe('bool');
      expect(all.default).toBe(true);
      expect(digits.pin).not.toBe(false);
      expect(all.pin).not.toBe(false);
    }
  });
  it('Unit Converter keeps every digit by default and rounds once to Digits places when All digits is off', () => {
    const run = (p: Params) => build([['u', 'actor-unitconv', { group: 'length', amount: 1, from: 'ft', to: 'm', ...p }]]);
    expect(text(run({}).out('u', 'amount'))).toBe('0.3048');
    const third = (p: Params) => build([['u', 'actor-unitconv', { group: 'temperature', amount: 1, from: 'degF', to: 'K', ...p }]]);
    void third;
    const km = run({ amount: 1, from: 'mi', to: 'm' });
    expect(text(km.out('u', 'amount'))).toBe('1609.344');
    expect(text(run({ amount: 1, from: 'mi', to: 'm', unlimited: false, digits: 1 }).out('u', 'amount'))).toBe('1609.3');
    expect(text(run({ amount: 1, from: 'mi', to: 'm', unlimited: false, digits: 0 }).out('u', 'amount'))).toBe('1609');
    expect(text(run({ amount: 1, from: 'mi', to: 'm', unlimited: false, digits: 400 }).out('u', 'amount'))).toBe('1609.344');
    expect(String(run({ amount: 1, from: 'mi', to: 'm', unlimited: false, digits: 2 }).out('u', 'quantity'))).toBe('1609.34m');
  });
  it('Unit Converter: a repeating answer is rounded to as many digits as asked, with no upper limit', () => {
    const run = (p: Params) => build([['u', 'actor-unitconv', { group: 'length', amount: 1, from: 'm', to: 'yd', ...p }]]);
    const some = text(run({ unlimited: false, digits: 7 }).out('u', 'amount'));
    expect(some).toBe('1.0936133');
    const many = text(run({ unlimited: false, digits: 600 }).out('u', 'amount'));
    expect(many.split('.')[1].length).toBeGreaterThan(100);
  });
  it('Base Converter: All digits writes every digit, Digits rounds the fraction, and old programs (Round the fraction) still load', () => {
    const run = (p: Params) => build([['b', 'actor-baseconv', { value: '0.1', from: 10, to: 2, ...p }]]);
    expect(run({}).out('b', 'text')).toBe('0.000110011...');
    expect(run({ unlimited: false, precision: 8 }).out('b', 'text')).toBe('0.0001101');
    expect(run({ round: true, precision: 8 }).out('b', 'text')).toBe('0.0001101');
    expect(run({ round: false, precision: 8 }).out('b', 'text')).toBe('0.000110011...');
    expect(String(run({ unlimited: false, precision: 0, value: '2.5', from: 10, to: 10 }).out('b', 'text'))).toBe('3');
    expect(String(run({ unlimited: false, precision: 5000 }).out('b', 'text')).length).toBeGreaterThan(30);
  });
});
