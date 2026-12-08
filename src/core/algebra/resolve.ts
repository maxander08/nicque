// Variable resolution for the Algebra Engine: one deterministic policy that decides what value (if any) each variable of an expression has.
//
// A variable can be given a value in three places. In order of precedence:
//   1. its setting pin, while a signal is connected there (the most specific: a wire is always what the user wants right now);
//   2. the value typed into its setting in the inspector (local to this node);
//   3. the Variables node, but only for a name the user *accepted as a variable reference* in the expression (a name that was never accepted is an
//      ordinary symbol, exactly as in every other module: see core/globals.ts).
// The first one that exists is used, whole; the sources never mix and never overwrite one another, and when a lower one is ignored the report says so.
// A variable with no value from any of them stays a symbol. Nothing is ever replaced by 0 or by an old value.
//
// Values may mention other variables of the same expression (x = 2y with y = 3 gives 6): they are resolved through each other, and a loop
// (x = y, y = x, or x = x + 1) is reported by name instead of being followed.
import * as X from './expr';
import type { Expr } from './expr';
import { AlgebraError } from './rational';
import { show } from './print';

export type Source = 'pin' | 'local' | 'variables';
export const SOURCES: readonly Source[] = ['pin', 'local', 'variables'];
const SOURCE_NAME: Record<Source, string> = { pin: 'the setting pin', local: 'the value typed in the setting', variables: 'the Variables node' };
export type Sources = Partial<Record<Source, Expr>>;

export interface Resolution {
  /** The fully resolved value of every variable that has one (the unknowns are not in it). */
  bind: Map<string, Expr>;
  /** Where each value came from. */
  source: Map<string, Source>;
  /** Plain notes: a source that was ignored because a stronger one exists. */
  notes: string[];
}

/** A value has to be a number or an expression: an equation, a list or a set cannot stand for a variable. */
export function checkAssignable(name: string, e: Expr): Expr {
  if (e.k === 'rel' || e.k === 'list' || e.k === 'set' || e.k === 'deriv') throw new AlgebraError(`The value of ${name} has to be a number or an expression, not ${e.k === 'rel' ? 'an equation or inequality' : 'a list'}.`, 'invalid');
  return e;
}

export function resolveBindings(names: readonly string[], get: (name: string) => Sources, protect: ReadonlySet<string> = new Set()): Resolution {
  const chosen = new Map<string, Expr>();
  const source = new Map<string, Source>();
  const notes: string[] = [];
  for (const name of names) {
    if (protect.has(name)) continue;
    const s = get(name);
    const first = SOURCES.find((k) => s[k] !== undefined);
    if (!first) continue;
    chosen.set(name, checkAssignable(name, s[first]!));
    source.set(name, first);
    for (const k of SOURCES) {
      if (k === first || s[k] === undefined) continue;
      if (!X.same(X.simplify(s[k]!), X.simplify(s[first]!))) notes.push(`${name}: ${SOURCE_NAME[first]} is used, so the value from ${SOURCE_NAME[k]} (${show(s[k]!)}) is ignored.`);
    }
  }
  const done = new Map<string, Expr>();
  const visit = (n: string, stack: readonly string[]): Expr => {
    const hit = done.get(n);
    if (hit) return hit;
    const e = chosen.get(n)!;
    const path = [...stack, n];
    const m = new Map<string, Expr>();
    for (const s of X.freeSyms(e)) {
      if (!chosen.has(s)) continue;
      const at = path.indexOf(s);
      if (at >= 0) throw new AlgebraError(`Circular definition: ${[...path.slice(at), s].join(' → ')}. A variable cannot be defined through itself.`, 'invalid');
      m.set(s, visit(s, path));
    }
    const r = m.size ? X.substitute(e, m) : X.simplify(e);
    done.set(n, r);
    return r;
  };
  const bind = new Map<string, Expr>();
  for (const n of chosen.keys()) bind.set(n, visit(n, []));
  return { bind, source, notes };
}
