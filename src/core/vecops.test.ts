import { describe, expect, it } from 'vitest';
import { fromPlain, toPlain } from '../nes/convert';
import { LA_OPS, defaultItem, runLinAlg, type Item, type LaSpec } from './linalgop';
import { VEC_OPS, vecOpDef, type VecSpec } from './vecops';
import { MATRIX_EXTRA } from './matops';

const cells = (xs: string[]) => xs.map((s) => fromPlain(s).row);
const vec = (name: string, xs: string[]): Item => ({ name, rows: xs.length, cols: 1, vec: true, cells: cells(xs) });
const mat = (name: string, rows: number, cols: number, xs: string[]): Item => ({ name, rows, cols, cells: cells(xs) });
const items: Item[] = [vec('u', ['1', '2', '3']), vec('v', ['4', '5', '6']), vec('w', ['7', '8', '10']), vec('z', ['1', '0', '0']), mat('G', 3, 3, ['2', '0', '0', '0', '3', '0', '0', '0', '4']), mat('A', 2, 2, ['4', '1', '2', '3'])];
const base: VecSpec = { op: 'add', items, a: 'u', b: 'v', c: 'w', d: 'z', scalar: '2', coeffs: '2, -1', p: '3', weights: '1, 2, 3', angle: 90, vfun: 'cos(t), sin(t), t', vt: 't', vt0: '0', vlo: '0', vhi: '1', ffun: 'x*y, y*z, z*x', vvars: 'x, y, z', vpt: '1, 1, 1', exact: true, steps: true };
const run = (op: string, patch: Partial<VecSpec> = {}) => {
  const vec: VecSpec = { ...base, op, ...patch };
  return runLinAlg({ op: 'det', items: vec.items, a: vec.a, b: vec.b, scalar: vec.scalar, rowops: '', exact: vec.exact, cat: 'vector', vec });
};
const txt = (r: ReturnType<typeof run>) => r.lines.map((l) => `${l.k ?? ''}: ${l.row ? toPlain(l.row) : ''} ${l.text ?? ''}`).join('\n');

describe('vector operations', () => {
  it('runs every operation without an unexpected failure', () => {
    for (const d of VEC_OPS) {
      const r = run(d.id, d.need === 'abM' ? { c: 'G' } : {});
      // an operation may refuse (a LaError message), but never with an internal exception message
      if (r.error) expect(r.error, `${d.id}: ${r.error}`).not.toMatch(/undefined|is not a function|Cannot read|NaN/);
      else expect(r.lines.length, d.id).toBeGreaterThan(0);
    }
  });
  it('adds, scales, and takes norms exactly', () => {
    expect(toPlain(run('add').main!)).toContain('5');
    expect(txt(run('norm'))).toContain('sqrt(14)');
    expect(run('dot').value).toBe(32);
    expect(run('cross').value).toBeGreaterThan(0);
    expect(txt(run('cross'))).toContain('-3');
    expect(run('triple').value).toBe(-3);
    expect(run('dist').value).toBeCloseTo(Math.sqrt(27), 9);
  });
  it('computes angles, projections and independence', () => {
    const a = run('angle', { a: 'z', b: 'u' });
    expect(a.value).toBeCloseTo(Math.acos(1 / Math.sqrt(14)), 8);
    expect(txt(run('proj'))).toContain('32/77');
    expect(run('indep', { items: items.slice(0, 3) }).value).toBe(1);
    const dep = run('indep', { items: [...items.slice(0, 2), vec('t', ['5', '7', '9'])] });
    expect(dep.value).toBe(0);
    expect(run('rank', { items: items.slice(0, 3) }).value).toBe(3);
  });
  it('refuses undefined operations with a reason', () => {
    expect(run('unit', { a: 'z', items: [...items, vec('o', ['0', '0', '0'])] , }).error).toBeUndefined();
    expect(run('unit', { a: 'o', items: [...items, vec('o', ['0', '0', '0'])] }).error).toMatch(/zero vector/);
    expect(run('add', { a: 'u', b: 'p', items: [...items, vec('p', ['1', '2'])] }).error).toMatch(/same dimension/);
    expect(run('cross', { a: 'p', b: 'p', items: [...items, vec('p', ['1', '2', '3', '4'])] }).error).toMatch(/3D/);
  });
  it('handles complex and symbolic entries', () => {
    const c = run('dot', { a: 'p', b: 'q', items: [vec('p', ['1+2i', '3']), vec('q', ['2', 'i'])] });
    expect(c.error).toBeUndefined(); expect(txt(c)).toContain('Hermitian');
    const s = run('add', { a: 'p', b: 'q', items: [vec('p', ['x', '1']), vec('q', ['2x', 'y'])] });
    expect(s.error).toBeUndefined(); expect(toPlain(s.main!)).toContain('3x');
    expect(run('norm', { a: 'p', items: [vec('p', ['x', '1'])] }).error).toMatch(/numeric/);
  });
  it('does lines and planes', () => {
    const r = run('lineint', { a: 'p', b: 'q', c: 'r', d: 's', items: [vec('p', ['0', '0']), vec('q', ['1', '1']), vec('r', ['0', '2']), vec('s', ['1', '-1'])] });
    expect(r.error).toBeUndefined(); expect(toPlain(r.main!)).toContain('1');
    const pl = run('plane3', { a: 'p', b: 'q', c: 'r', items: [vec('p', ['0', '0', '0']), vec('q', ['1', '0', '0']), vec('r', ['0', '1', '0'])] });
    expect(txt(pl)).toContain('z');
    expect(run('distplane', { a: 'p', b: 'q', c: 'r', items: [vec('p', ['1', '2', '3']), vec('q', ['0', '0', '0']), vec('r', ['0', '0', '1'])] }).value).toBe(3);
    expect(run('planeint', { a: 'p', b: 'q', c: 'r', d: 's', items: [vec('p', ['0', '0', '0']), vec('q', ['1', '0', '0']), vec('r', ['0', '0', '0']), vec('s', ['0', '1', '0'])] }).error).toBeUndefined();
  });
  it('differentiates and integrates vector functions, and does field calculus', () => {
    expect(run('vfdiff').error).toBeUndefined();
    expect(run('vfint').error).toBeUndefined();
    for (const k of ['grad', 'div', 'curl', 'jac']) expect(run(k).error, k).toBeUndefined();
  });
});

describe('more matrix operations', () => {
  const m = (op: string, scalar = '2', its: Item[] = [mat('A', 2, 2, ['4', '1', '2', '3']), mat('B', 2, 2, ['1', '0', '0', '2']), vec('b', ['1', '2'])]) => {
    const spec: LaSpec = { op: op as never, items: its, a: 'A', b: op === 'cramer' ? 'b' : 'B', scalar, rowops: '', exact: true };
    return runLinAlg(spec);
  };
  it('has every extra operation in the list and runs it', () => {
    for (const o of MATRIX_EXTRA) { expect(LA_OPS.some(([v]) => v === o)).toBe(true); const r = m(o, '2', o === 'cholesky' || o === 'definite' ? [mat('A', 2, 2, ['4', '1', '1', '3']), mat('B', 2, 2, ['1', '0', '0', '2']), vec('b', ['1', '2'])] : undefined); expect(r.error, `${o}: ${r.error}`).toBeUndefined(); }
    expect(toPlain(m('power', '2').main!)).toContain('18');
    expect(m('adjugate').error).toBeUndefined();
    expect(m('cramer', '2', [mat('A', 2, 2, ['4', '1', '2', '3']), vec('b', ['1', '2'])]).error).toBeUndefined();
  });
  it('keeps the default items', () => { expect(defaultItem(1).name).toBe('A'); expect(vecOpDef('dot').need).toBe('ab'); });
});

it('prints samples', () => {
  for (const [o, p] of [['unit', {}], ['angle', {}], ['proj', {}], ['gs', { items: items.slice(0, 3) }], ['orthonormal', { items: items.slice(0, 2) }], ['paramline', {}], ['planeeq', {}], ['coords', { a: 'w', items: items.slice(0, 3) }], ['vfdiff', {}], ['grad', { ffun: 'x^2*y' }], ['cond', {}]] as [string, Partial<VecSpec>][]) {
    const r = o === 'cond' ? { lines: [], error: undefined } as any : run(o, p);
    console.log('--', o, r.error ?? '', '\n' + txt(r));
  }
});
