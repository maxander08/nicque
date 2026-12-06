import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ENGINE_EQ_SIZES, ENGINE_GEOM, engineExprBox, engineLadder, fitLines } from './EngineMath';
import { typeset } from '../nes/typeset';
import { fromPlain } from '../nes/convert';
import { nodeDims } from '../core/registry';
import { getDef } from '../core/registry';

// The two Engines (Calculus and Linear Algebra) take their equation sizes, pane room and geometry from EngineMath.ts.
const row = (s: string) => fromPlain(s).row;

describe('Engine math sizing', () => {
  it('has one descending ladder, extended in half-point steps below its last rung', () => {
    expect([...ENGINE_EQ_SIZES].sort((a, b) => b - a)).toEqual(ENGINE_EQ_SIZES);
    const l = engineLadder();
    expect(l.slice(0, ENGINE_EQ_SIZES.length)).toEqual(ENGINE_EQ_SIZES);
    expect(l[l.length - 1]).toBe(6);
  });

  it('gives both Engines the same pane for the same node size (graph above, divider, stepper row)', () => {
    const a = nodeDims({ id: 'a', type: 'engine-calculus', params: {} } as any, getDef('engine-calculus')!);
    const b = nodeDims({ id: 'b', type: 'engine-linalg', params: {} } as any, getDef('engine-linalg')!);
    expect(a.w).toBe(b.w); // one width (ENGINE_W); the faces differ only in height (LINALG_DIM is shorter)
    expect(b.h).toBeLessThan(a.h);
    const box = engineExprBox(a.w, a.h, { ro: false, graph: true });
    expect(box.availW).toBe(a.w - ENGINE_GEOM.CHROME_W - 2 * ENGINE_GEOM.GUTTER);
    expect(Math.round(box.availH!)).toBe(145); // measured in the browser: the expression pane is 145.3 px high
    expect(engineExprBox(a.w, a.h, { ro: true, graph: true }).availH).toBeGreaterThan(box.availH!);
    // the same formula at the shorter face's size: same width, less height
    const boxB = engineExprBox(b.w, b.h, { ro: false, graph: true });
    expect(boxB.availW).toBe(box.availW);
    expect(boxB.availH!).toBeLessThan(box.availH!);
  });

  it('sets a short expression at the top of the ladder, and the same expression at the same size every time', () => {
    const r = [row('x^2 + 1')];
    const f1 = fitLines(r, 182, 145), f2 = fitLines(r, 182, 145);
    expect(f1).toEqual(f2);
    expect(f1).toEqual({ size: ENGINE_EQ_SIZES[0], shown: 1 });
  });

  it('shrinks all the lines together (never one line alone) and never overflows the width while a rung fits', () => {
    const rows = [row('x^2 + 1'), row('sin(x) * cos(3x) + exp(-x^2) + 12345'), row('y')];
    const f = fitLines(rows, 170, 400);
    expect(f.shown).toBe(3);
    for (const r of rows) { const b = typeset(r, f.size).box; expect(b.w + 2 * Math.max(2, f.size * 0.12)).toBeLessThanOrEqual(170); }
    expect(f.size).toBeLessThan(ENGINE_EQ_SIZES[0]);
    expect(f.size).toBeGreaterThanOrEqual(8);
  });

  it('stacks fewer lines before it goes below the readable minimum', () => {
    const rows = Array.from({ length: 8 }, () => row('x^2 + 1'));
    const f = fitLines(rows, 182, 100);
    expect(f.size).toBeGreaterThanOrEqual(12);
    expect(f.shown).toBeGreaterThanOrEqual(1);
    expect(f.shown).toBeLessThan(8);
  });
});

describe('Engine faces: one stylesheet, centred panes', () => {
  const css = readFileSync(join(__dirname, '..', 'nes', 'nes.css'), 'utf8');
  it('puts the button gutter on both sides of the expression pane and centres its content', () => {
    const rule = css.slice(css.indexOf('\n.eng-expr {'), css.indexOf('}', css.indexOf('\n.eng-expr {')));
    expect(rule).toContain('padding: 0 var(--eng-gutter)');
    expect(rule).toContain('align-items: center');
    expect(rule).toContain('justify-content: center');
  });
  it('declares no Engine-specific equation size in CSS', () => {
    const eng = css.slice(css.indexOf('Engine faces'), css.indexOf('Matrix and Vector (Base Data)'));
    expect(eng).not.toMatch(/\.(calc-line|la-eq|la-lhs|la-rhs|eng-lines)[^{]*\{[^}]*font-size/);
  });
});
