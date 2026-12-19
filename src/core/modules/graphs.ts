// The 2D Graph and the 3D Graph: Behavior modules that draw an Equation. They own the graphing that the Meter used to do for equations (the Meter keeps
// numeric signals and files). The drawing itself is the environment's own: samplePlot + EquationPlot for curves, buildSurfaces + Surface3D for
// surfaces, and the full-size window (pan, turn, zoom, full screen) is the Meter window, so nothing is drawn twice.
import type { ModuleDef, ParamDef } from '../types';
import { isEquation, splitEquations } from '../equation';
import { buildSurfaces, type Source, type SurfaceSet } from '../multivar';
import { isObjectRow } from '../nesobject';
import { decodeRows } from '../../nes/store';
import { toPlain as nesPlain } from '../../nes/convert';
import { inp, num, txt } from './kit';
import { performanceParam } from './perf';
import { ENGINE_SQUARE } from './engines';

const base = { category: 'Behavior' as const, family: 'behavior' as const, size: 'square' as const };

/** The first line of an expression is “z = …”, “f(x, y) = …” or just the expression. */
const stripZ = (s: string) => s.replace(/^\s*(?:z|f\s*\(\s*x\s*,\s*y\s*\))\s*=(?!=)/i, '').trim();

export { graph2d } from './graph2d';

/** Surfaces already worked out, by what they were worked out from. A workspace of many 3D Graphs usually draws a few distinct surfaces many times over; the grid of one is built once
 *  and shared (nothing reads a SurfaceSet to change it), so the thousandth copy costs a lookup. The least recently used go first. */
const SURFACES = new Map<string, SurfaceSet>();
const SURFACES_MAX = 400;
function cachedSurfaces(sources: Source[], win: { xMin: number; xMax: number; yMin: number; yMax: number }, res: number, t: number): SurfaceSet {
  const key = JSON.stringify([sources.map((s) => [s.src, s.nes ?? null]), win.xMin, win.xMax, win.yMin, win.yMax, res, t]);
  const hit = SURFACES.get(key);
  if (hit) { SURFACES.delete(key); SURFACES.set(key, hit); return hit; }
  const surf = buildSurfaces(sources, [], win, res, t); // throws as before when the surface cannot be built (nothing is cached then)
  SURFACES.set(key, surf);
  if (SURFACES.size > SURFACES_MAX) SURFACES.delete(SURFACES.keys().next().value as string);
  return surf;
}

const surfaceParams: ParamDef[] = [
  { ...(txt('expr', 'Equation', 'sin(x) * cos(y)', 'The surface z = ƒ(x, y): any expression in x and y (and t, the simulation time in seconds). Put one surface on each line, or split them with “;”, to draw several. A leading “z =” is fine. Used when no Equation is connected.', { multiline: true, maxLength: 6000, placeholder: 'z = sin(x) * cos(y)' })), noVars: ['x', 'y', 't'], nesKey: 'nes', nesMulti: true, pinType: 'nes' } as ParamDef,
  { ...txt('nes', 'Equation structure', '', 'The structured form (NES) of the surfaces, kept next to the text. Only used while it agrees with the text.', { maxLength: 400000 }), hidden: true },
  num('xMin', 'x min', -5, -1e6, 1e6, 0.1, 'The left edge of the surface in x.'),
  num('xMax', 'x max', 5, -1e6, 1e6, 0.1, 'The right edge of the surface in x. It has to be greater than x min.'),
  num('yMin', 'y min', -5, -1e6, 1e6, 0.1, 'The near edge of the surface in y.'),
  num('yMax', 'y max', 5, -1e6, 1e6, 0.1, 'The far edge of the surface in y. It has to be greater than y min.'),
  num('res', 'Grid resolution', 40, 8, 200, 4, 'How many grid lines the surface has in each direction. More is smoother and slower.'),
  performanceParam('graph'),
];

export const graph3d: ModuleDef = {
  ...base, squarable: true, squareDim: ENGINE_SQUARE, type: 'graph3d', name: '3D Graph', caption: '3D Graph', glyph: '3D', source: true, keywords: 'graph plot surface function equation z x y draw 3d mesh',
  inputs: [inp('eq', 'Equation', 'nes', 'Surfaces z = ƒ(x, y) to draw: the NES output of a Calculus Engine set to 3D. While it is connected, its expressions replace the Equation set here.', 'top', true)],
  outputs: [],
  params: surfaceParams,
  run(c) {
    let sources: Source[];
    if (c.has('eq')) {
      const v = c.get('eq');
      if (!isEquation(v)) { c.view({}); return c.fail('The Equation input needs an NES object from an Equation node or a Calculus Engine.'); }
      if (v.nes?.some(isObjectRow)) { c.view({}); return c.fail('A matrix or a vector is not a surface. Show it with a Display.'); }
      sources = v.exprs.map((e, i) => ({ src: stripZ(e), nes: v.nes?.[i] })).filter((s) => s.src);
    } else {
      const rows = decodeRows(c.str('expr'), c.str('nes')).filter((r) => r.length > 0);
      if (rows.some(isObjectRow)) { c.view({}); return c.fail('A matrix or a vector is not a surface. Show it with a Display.'); }
      const texts = rows.length ? rows.map((r) => stripZ(nesPlain(r))) : splitEquations(c.str('expr')).map(stripZ);
      sources = texts.filter(Boolean).map((src, i) => ({ src, nes: rows.length === texts.length ? rows[i] : undefined }));
    }
    if (!sources.length) { c.view({}); return c.fail('Enter a surface z = ƒ(x, y), for example sin(x) * cos(y).'); }
    if (!(c.num('xMax') > c.num('xMin'))) { c.view({}); return c.fail('x max must be greater than x min.'); }
    if (!(c.num('yMax') > c.num('yMin'))) { c.view({}); return c.fail('y max must be greater than y min.'); }
    const usesT = sources.some((s) => /\bt\b/.test(s.src));
    try {
      const surf = cachedSurfaces(sources, { xMin: c.num('xMin'), xMax: c.num('xMax'), yMin: c.num('yMin'), yMax: c.num('yMax') }, c.num('res'), usesT ? c.time / 1000 : 0);
      if (surf.invalid > 0) c.warn('Parts of the surface are undefined or run off to infinity; they are left as gaps.');
      c.view({ surf, dim: '3d' });
    } catch (e) { c.view({}); return c.fail(e instanceof Error ? e.message : String(e)); }
    if (usesT) c.wake(c.tickMs);
  },
  doc: {
    summary: 'Draws surfaces z = ƒ(x, y) as a 3D graph.',
    runtime: 'Type the surface in the Equation setting (or connect the NES output of a Calculus Engine set to 3D); the grid is worked out over the x and y range set here. The face shows a still picture; the expand button opens the full-size graph, which you can turn, pan and zoom; that window has a full-screen button that takes it to the whole screen.',
    errors: ['An expression that cannot be read, or a range whose max is not greater than its min, gives an error naming the problem.', 'Parts of the surface that are undefined (a pole, a square root of a negative) are left as gaps, with a warning.'],
    examples: ['sin(x) * cos(y)', 'x^2 - y^2 (a saddle)', 'exp(-(x^2 + y^2) / 4)'],
  },
};
