// Equation templates: a convenient way to enter a graph family. A template is not a mathematical engine of its own: it builds an exact NES
// relation (an algebra Expr) from its parameters, and the relation goes through the same pipeline as a relation typed by hand (a line and an
// unrotated vertical parabola are functions of x and go through the function sampler).
//
// The parameters are ordinary symbols of the template's relation, so they are resolved by the one variable pipeline (scope.ts): each has a
// setting pin, a typed value, or a Variables-node value, and an exact value stays exact up to the moment of drawing.
import * as X from '../algebra/expr';
import type { Expr } from '../algebra/expr';
import * as R from '../algebra/rational';
import type { Q } from '../algebra/rational';
import { compileExpr } from './compile';
import type { ModeId } from './modes';

export interface TemplateParam { name: string; label: string; def: string; doc: string }
export interface TemplateDef { id: ModeId; params: TemplateParam[]; orient?: { options: [string, string][]; def: string } }

const P = (name: string, label: string, def: string, doc: string): TemplateParam => ({ name, label, def, doc });
const CENTER = [P('h', 'h', '0', 'The x coordinate of the centre (or vertex).'), P('k', 'k', '0', 'The y coordinate of the centre (or vertex).')];
const ROT = P('rot', 'Rotation (°)', '0', 'Turns the curve about (h, k) by this angle in degrees, counter-clockwise. 30, 45 and 60 stay exact (cos 30° = √3/2).');

export const TEMPLATES: TemplateDef[] = [
  { id: 'line', params: [P('m', 'm', '1', 'The slope.'), P('b', 'b', '0', 'The y-intercept.')] },
  { id: 'parabola', params: [P('a', 'a', '1', 'The scale; its sign is the direction. It cannot be zero.'), ...CENTER, ROT], orient: { options: [['vertical', 'Vertical (y = a(x − h)² + k)'], ['horizontal', 'Horizontal (x = a(y − k)² + h)']], def: 'vertical' } },
  { id: 'circle', params: [...CENTER, P('r', 'r', '5', 'The radius. It has to be positive.')] },
  { id: 'ellipse', params: [...CENTER, P('a', 'a', '5', 'The semi-axis along x (before rotation). It cannot be zero.'), P('b', 'b', '3', 'The semi-axis along y (before rotation). It cannot be zero.'), ROT] },
  { id: 'hyperbola', params: [...CENTER, P('a', 'a', '3', 'The semi-axis of the opening direction. It cannot be zero.'), P('b', 'b', '2', 'The other semi-axis. It cannot be zero.'), ROT], orient: { options: [['horizontal', 'Horizontal ((x − h)²/a² − (y − k)²/b² = 1)'], ['vertical', 'Vertical ((y − k)²/a² − (x − h)²/b² = 1)']], def: 'horizontal' } },
  { id: 'conic', params: ['A', 'B', 'C', 'D', 'E', 'F'].map((n, i) => P(n, n, ['1', '0', '1', '0', '0', '-25'][i]!, `The coefficient ${n} of Ax² + Bxy + Cy² + Dx + Ey + F = 0.`)) },
];
export const TEMPLATE_BY_ID = new Map(TEMPLATES.map((t) => [t.id, t] as const));
export const isTemplate = (m: string): boolean => TEMPLATE_BY_ID.has(m as ModeId);
export const orientOf = (mode: ModeId, raw: unknown): string => {
  const o = TEMPLATE_BY_ID.get(mode)?.orient;
  return o ? (o.options.some(([v]) => v === raw) ? String(raw) : o.def) : '';
};

const x = X.sym('x'), y = X.sym('y');
const sym = (n: string) => X.sym(n);
const sq = (e: Expr) => X.pow(e, X.int(2));

/** Coefficient lookup: the symbol (for the generic equation) or a bound exact value. */
export type Coef = (name: string) => Expr;
export const symbolic: Coef = (n) => sym(n);

export interface Built {
  /** The relation in x and y. */
  rel: Expr;
  /** When the graph is y = ƒ(x) the right-hand side, so it is drawn by the function sampler. */
  yOfX?: Expr;
}

const isZeroValue = (e: Expr): boolean => X.isZero(X.simplify(e));

/**
 * The relation of a template. `c` gives each parameter; rotation is applied by exact substitution of the rotated coordinates
 * (u, v) = ((x − h)cos φ + (y − k) sin φ, −(x − h) sin φ + (y − k) cos φ), which keeps every conic a conic.
 */
export function buildTemplate(mode: ModeId, orient: string, c: Coef): Built {
  const rotated = TEMPLATE_BY_ID.get(mode)?.params.some((p) => p.name === 'rot') ? !isZeroValue(c('rot')) : false;
  const frame = (): Map<string, Expr> => {
    const dx = X.sub(x, c('h')), dy = X.sub(y, c('k'));
    if (!rotated) return new Map([['u', dx], ['v', dy]]);
    const phi = X.simplify(X.mul(c('rot'), X.PI, X.frac(1, 180)));
    const co = X.simpFn('cos', [phi]), si = X.simpFn('sin', [phi]);
    return new Map([['u', X.add(X.mul(dx, co), X.mul(dy, si))], ['v', X.add(X.mul(X.neg(dx), si), X.mul(dy, co))]]);
  };
  const u = sym('u'), v = sym('v');
  const turn = (rel: Expr): Expr => X.substitute(rel, frame());
  switch (mode) {
    case 'line': {
      const rhs = X.add(X.mul(c('m'), x), c('b'));
      return { rel: X.rel('=', y, rhs), yOfX: rhs };
    }
    case 'parabola': {
      if (orient === 'horizontal') return { rel: turn(X.rel('=', u, X.mul(c('a'), sq(v)))) };
      const rel = turn(X.rel('=', v, X.mul(c('a'), sq(u))));
      return rotated ? { rel } : { rel, yOfX: X.add(X.mul(c('a'), sq(X.sub(x, c('h')))), c('k')) };
    }
    case 'circle': return { rel: turn(X.rel('=', X.add(sq(u), sq(v)), sq(c('r')))) };
    case 'ellipse': return { rel: turn(X.rel('=', X.add(X.div(sq(u), sq(c('a'))), X.div(sq(v), sq(c('b')))), X.ONE)) };
    case 'hyperbola': {
      const [p, q] = orient === 'vertical' ? [v, u] : [u, v];
      return { rel: turn(X.rel('=', X.sub(X.div(sq(p), sq(c('a'))), X.div(sq(q), sq(c('b')))), X.ONE)) };
    }
    case 'conic': {
      const l = X.add(X.mul(c('A'), sq(x)), X.mul(c('B'), x, y), X.mul(c('C'), sq(y)), X.mul(c('D'), x), X.mul(c('E'), y), c('F'));
      return { rel: X.rel('=', l, X.ZERO) };
    }
    default: throw new Error(`${mode} is not a template.`);
  }
}

// ---- validation and classification -----------------------------------------------------------------------------------------------------

/** A bound parameter as a double (a value like √2 or π/3 is evaluated once, here). */
export function coefNumber(e: Expr): number {
  const s = X.simplify(e);
  return s.k === 'num' ? Number(s.q.n) / Number(s.q.d) : compileExpr(s, [])(new Float64Array(0));
}

/** An exact rational when the value is one, otherwise a 15-digit approximation (so a conic with an irrational coefficient is classified, not guessed). */
function toQ(e: Expr): Q | null {
  const s = X.simplify(e);
  if (s.k === 'num') return s.q;
  const v = coefNumber(s);
  return Number.isFinite(v) ? R.parseQ(v.toPrecision(15)) ?? null : null;
}

export interface ConicKind { type: 'circle' | 'ellipse' | 'parabola' | 'hyperbola' | 'point' | 'lines' | 'line' | 'imaginary' | 'constant'; note: string; point?: [number, number] }

/** What the second-degree relation Ax² + Bxy + Cy² + Dx + Ey + F = 0 is, from the exact invariants Δ = B² − 4AC and the determinant of its matrix. */
export function classifyConic(co: readonly Expr[]): ConicKind | null {
  const q = co.map(toQ);
  if (q.some((v) => v === null)) return null;
  const [A, B, C, D, E, F] = q as Q[];
  const m = R.mul, a = R.add, s = R.sub, half = R.HALF_Q, quarter = R.q(1n, 4n);
  if (R.isZero(A!) && R.isZero(B!) && R.isZero(C!)) {
    return R.isZero(D!) && R.isZero(E!)
      ? { type: 'constant', note: R.isZero(F!) ? 'Every point satisfies 0 = 0.' : 'The relation is a false constant statement: it has no solutions.' }
      : { type: 'line', note: 'Degenerate: A = B = C = 0, so this is a line, not a conic.' };
  }
  const disc = s(m(B!, B!), m(R.qi(4), m(A!, C!)));
  const hb = m(B!, half), hd = m(D!, half), he = m(E!, half);
  // determinant of [[A, B/2, D/2], [B/2, C, E/2], [D/2, E/2, F]]
  const det = a(s(m(A!, s(m(C!, F!), m(he, he))), m(hb, s(m(hb, F!), m(he, hd)))), m(hd, s(m(hb, he), m(C!, hd))));
  void quarter;
  if (!R.isZero(det)) {
    const ds = R.sign(disc);
    if (ds === 0) return { type: 'parabola', note: 'A parabola.' };
    if (ds > 0) return { type: 'hyperbola', note: 'A hyperbola.' };
    // real only when the determinant and A + C have opposite signs
    if (R.sign(det) * R.sign(a(A!, C!)) >= 0) return { type: 'imaginary', note: 'An ellipse with no real points (x² + y² = −1 is of this kind).' };
    return R.isZero(B!) && R.eq(A!, C!) ? { type: 'circle', note: 'A circle.' } : { type: 'ellipse', note: 'An ellipse.' };
  }
  const ds = R.sign(disc);
  if (ds < 0) {
    const den = R.neg(disc); // 4AC − B²
    const px = R.div(s(m(B!, E!), m(R.qi(2), m(C!, D!))), den), py = R.div(s(m(B!, D!), m(R.qi(2), m(A!, E!))), den);
    return { type: 'point', note: 'Degenerate: a single point.', point: [Number(px.n) / Number(px.d), Number(py.n) / Number(py.d)] };
  }
  return { type: 'lines', note: ds > 0 ? 'Degenerate: two intersecting lines.' : 'Degenerate: parallel lines, one repeated line, or no real points.' };
}

/** A message when the parameters do not describe the curve (so the graph is refused instead of drawing something else), else undefined. */
export function validateTemplate(mode: ModeId, c: Coef): string | undefined {
  const n = (k: string) => coefNumber(c(k));
  const bad = (k: string) => !Number.isFinite(n(k));
  const names = TEMPLATE_BY_ID.get(mode)?.params.map((p) => p.name) ?? [];
  const nan = names.find(bad);
  if (nan) return `The value of ${nan} is not a real number.`;
  switch (mode) {
    case 'parabola': if (n('a') === 0) return 'A parabola needs a ≠ 0: with a = 0 the equation is a line.'; break;
    case 'circle': if (!(n('r') > 0)) return 'A circle needs a radius r > 0.'; break;
    case 'ellipse': if (n('a') === 0 || n('b') === 0) return 'An ellipse needs a ≠ 0 and b ≠ 0.'; break;
    case 'hyperbola': if (n('a') === 0 || n('b') === 0) return 'A hyperbola needs a ≠ 0 and b ≠ 0.'; break;
    default: break;
  }
  return undefined;
}
