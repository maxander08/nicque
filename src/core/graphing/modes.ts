// The graph types of the 2D Graph, their grouping, and what each one reads. One table: the settings, the selector and the variable analysis all
// come from it, so they cannot disagree about which names are coordinates and which are parameters.
//
// Selection follows the Algebra Engine's convention (a Category setting, then an Operation setting that lists only that category's entries),
// so the graph type is chosen the way every Engine chooses an operation, and no new control is introduced.
import type { Params } from '../types';

export type ModeId = 'function' | 'relation' | 'line' | 'parabola' | 'circle' | 'ellipse' | 'hyperbola' | 'conic' | 'parametric' | 'polar' | 'sequence' | 'ode';
export type GroupId = 'functions' | 'templates' | 'coordinates' | 'discrete' | 'differential';

export const GROUPS: [GroupId, string][] = [
  ['functions', 'Functions'], ['templates', 'Equation templates'], ['coordinates', 'Coordinate modes'], ['discrete', 'Discrete mathematics'], ['differential', 'Differential equations'],
];

export interface ModeDef { id: ModeId; group: GroupId; label: string; doc: string }
export const MODES: ModeDef[] = [
  { id: 'function', group: 'functions', label: 'Function', doc: 'y = ƒ(x): the Equation that is connected, or the function written here.' },
  { id: 'relation', group: 'functions', label: 'Relation', doc: 'Any equation or inequality in x and y: x² + y² = 25, xy = 4, y² = x³ − x, y > x².' },
  { id: 'line', group: 'templates', label: 'Line', doc: 'y = mx + b.' },
  { id: 'parabola', group: 'templates', label: 'Parabola', doc: 'y = a(x − h)² + k, or x = a(y − k)² + h.' },
  { id: 'circle', group: 'templates', label: 'Circle', doc: '(x − h)² + (y − k)² = r².' },
  { id: 'ellipse', group: 'templates', label: 'Ellipse', doc: '(x − h)²/a² + (y − k)²/b² = 1, optionally rotated.' },
  { id: 'hyperbola', group: 'templates', label: 'Hyperbola', doc: '(x − h)²/a² − (y − k)²/b² = 1, or the vertical form, optionally rotated.' },
  { id: 'conic', group: 'templates', label: 'General conic', doc: 'Ax² + Bxy + Cy² + Dx + Ey + F = 0.' },
  { id: 'parametric', group: 'coordinates', label: 'Parametric', doc: 'x = x(t), y = y(t).' },
  { id: 'polar', group: 'coordinates', label: 'Polar', doc: 'r = r(θ).' },
  { id: 'sequence', group: 'discrete', label: 'Sequence', doc: 'aₙ = ƒ(n), or a recurrence aₙ₊₁ = g(n, aₙ) with initial values.' },
  { id: 'ode', group: 'differential', label: 'Differential equation', doc: 'dy/dx = ƒ(x, y) or y″ = ƒ(x, y, y′) with initial conditions, solved numerically.' },
];
export const MODE_BY_ID = new Map(MODES.map((m) => [m.id, m] as const));
export const modesOf = (g: GroupId): ModeDef[] => MODES.filter((m) => m.group === g);

export const graphGroup = (p: Params): GroupId => (GROUPS.some(([g]) => g === p.gcat) ? (p.gcat as GroupId) : 'functions');
/** The graph type in effect: the chosen one when it belongs to the chosen category, otherwise the category's first. Graphs saved before the types existed are Function. */
export function graphMode(p: Params): ModeDef {
  const g = graphGroup(p);
  const chosen = MODE_BY_ID.get(String(p.gmode) as ModeId);
  return chosen && chosen.group === g ? chosen : modesOf(g)[0]!;
}

/** The names a mode gives a meaning of its own: they are sampled by the graph and are never parameters that need a value. */
export function reservedNames(mode: ModeId, p: Params): string[] {
  switch (mode) {
    case 'function': return ['x', 't'];
    case 'relation': case 'line': case 'parabola': case 'circle': case 'ellipse': case 'hyperbola': case 'conic': return ['x', 'y'];
    case 'parametric': return ['t'];
    case 'polar': return ['theta'];
    case 'sequence': return p.sform === 'recursive' ? ['n', 'a', 'b'] : ['n'];
    case 'ode': return [depName(p), indepName(p)];
  }
}
export const depName = (p: Params): string => String(p.dep ?? 'y').trim() || 'y';
export const indepName = (p: Params): string => String(p.ivar ?? 'x').trim() || 'x';
/** Modes whose picture is drawn from geometry layers (the others are y = ƒ(x) curves). */
export const usesEqualAxes = (m: ModeId): boolean => !['function', 'sequence', 'ode', 'line'].includes(m);
