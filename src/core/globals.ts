// Global variables. A variable defined in any Variables module is known everywhere: a condition can use it, and so can any
// setting of any module (a number setting that holds `x`, a text setting that holds `Score: score`). This file holds the
// names that are defined (so the inspector can suggest them and highlight them), and the rules that put a variable's value
// into a setting while the program runs.
import type { Graph, ModuleDef, ParamDef, Params } from './types';
import { evaluateExpr } from './condexpr';
import { variableNames } from './nest';
import { toExactText } from './util';
import { isNesObject, nesForSetting } from './varnes';

const SEGMENT = /^[A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]*$/;
/** A name an expression can use: letters, digits and _ , and not starting with a digit. `a.b` is a variable b inside a. */
export const isVarName = (name: string): boolean => name.split('.').every((s) => SEGMENT.test(s));

let declared: ReadonlySet<string> = new Set();
let version = 0;
const listeners = new Set<() => void>();

export const declaredVars = (): ReadonlySet<string> => declared;
export const declaredVersion = () => version;
export const onDeclaredChange = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };

export function setDeclaredVars(names: Iterable<string>): void {
  const next = new Set<string>();
  for (const n of names) if (isVarName(n)) next.add(n);
  if (next.size === declared.size && [...next].every((n) => declared.has(n))) return;
  declared = next;
  version++;
  listeners.forEach((f) => f());
}

/** The names of every variable defined in a graph, in the order they appear. */
export function variableNamesOf(graph: Pick<Graph, 'nodes'>): string[] {
  const out: string[] = [];
  for (const n of Object.values(graph.nodes)) {
    if (n?.type !== 'logic-variables') continue;
    for (const v of variableNames(n.params ?? {})) if (isVarName(v.full) && !out.includes(v.full)) out.push(v.full);
  }
  return out;
}

/** Keep the registry of defined names in step with a graph (called wherever settings are read back against the graph). */
export const syncDeclared = (graph: Pick<Graph, 'nodes'>): void => setDeclaredVars(variableNamesOf(graph));

const WORD = /[A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]*(?:\.[A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]*)*/g;

/** One piece of a text: plain, or the name of a defined variable. Used by the inspector to highlight them, and by the runtime to fill them in. */
export interface Piece { text: string; variable: boolean }

/** Split a text at the names of defined variables. A name followed by `(` is a function call, not a variable. */
export function splitVars(text: string, names: ReadonlySet<string> = declared, keep: readonly string[] = []): Piece[] {
  if (!text || names.size === 0) return [{ text, variable: false }];
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const at = m.index ?? 0;
    let name = m[0];
    // “a.b” where only “a” is defined: the variable is “a”, and “.b” stays text.
    while (name && !names.has(name)) { const dot = name.lastIndexOf('.'); if (dot < 0) { name = ''; break; } name = name.slice(0, dot); }
    if (!name || keep.includes(name)) continue;
    if (/^\s*\(/.test(text.slice(at + name.length))) continue;
    if (at > last) out.push({ text: text.slice(last, at), variable: false });
    out.push({ text: name, variable: true });
    last = at + name.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), variable: false });
  return out.length ? out : [{ text, variable: false }];
}

/** Does this setting text use a defined variable? */
export const mentionsVar = (text: unknown, keep: readonly string[] = []): boolean =>
  typeof text === 'string' && declared.size > 0 && splitVars(text, declared, keep).some((p) => p.variable);

/** A setting that takes variables: a number or a text setting that isn't a variable's own definition. */
export const takesVars = (p: ParamDef): boolean => (p.kind === 'number' || p.kind === 'text') && !p.noVars && !p.hidden;
/** The names a setting must leave alone: the ones its module fixes (the Equation's own x and t) and the ones the user marked as ordinary symbols. */
export const keepOf = (p: ParamDef, params?: Params): readonly string[] => {
  const fixed = Array.isArray(p.noVars) ? p.noVars : [];
  const mine = params ? symbolicOf(params, p.key) : [];
  return mine.length ? [...fixed, ...mine] : fixed;
};

// ---- explicit symbols --------------------------------------------------------------------------------------------------------------------
// By default a name that matches a defined variable is that variable (it is tinted, and its value goes in while the program runs). In an
// expression such as f(y) = y² + 1 the user may want y to stay the symbol it is. That choice is stored with the module, under `_sym`, as
// the names kept symbolic in each setting: { expr: ['y'] }. It is a property of the setting's text, not of the variable, so it survives
// the variable being renamed, reassigned, deleted or created again: a symbol never turns into a reference because a same-named variable appears.
export const SYM_KEY = '_sym';
export type Symbolic = Record<string, string[]>;
const MAX_SYMBOLS = 64;

/** The names kept symbolic in one setting of a module. */
export function symbolicOf(params: Params | undefined, key: string): string[] {
  const all = params?.[SYM_KEY];
  const list = all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, unknown>)[key] : undefined;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && isVarName(x)) : [];
}

/** A stored `_sym` made safe (it comes from saved projects and imports, so it may be damaged or hostile). Undefined when nothing is left. */
export function cleanSymbolic(v: unknown): Symbolic | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Symbolic = {};
  for (const [k, list] of Object.entries(v as Record<string, unknown>).slice(0, 200)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype' || !Array.isArray(list)) continue;
    const names = [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length <= 60 && isVarName(x)))].slice(0, MAX_SYMBOLS);
    if (names.length) out[k] = names;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The `_sym` value after marking `name` symbolic (or a variable reference again) in one setting. Undefined when none is left. */
export function setSymbolic(params: Params, key: string, name: string, symbolic: boolean): Symbolic | undefined {
  const all: Symbolic = { ...(cleanSymbolic(params[SYM_KEY]) ?? {}) };
  const cur = new Set(all[key] ?? []);
  if (symbolic) cur.add(name); else cur.delete(name);
  if (cur.size) all[key] = [...cur].slice(0, MAX_SYMBOLS); else delete all[key];
  return Object.keys(all).length ? all : undefined;
}

/** Forget the names of a setting that its text no longer uses, so typing the name again later offers the variable afresh. */
export function pruneSymbolic(params: Params, key: string, text: string): Symbolic | undefined | null {
  const mine = symbolicOf(params, key);
  if (!mine.length) return null;
  const used = new Set((text.match(WORD) ?? []));
  const keep = mine.filter((n) => used.has(n) || [...used].some((u) => u.startsWith(`${n}.`)));
  if (keep.length === mine.length) return null;
  const all: Symbolic = { ...(cleanSymbolic(params[SYM_KEY]) ?? {}) };
  if (keep.length) all[key] = keep; else delete all[key];
  return Object.keys(all).length ? all : undefined;
}

export type Lookup = (name: string) => { found: boolean; value: unknown };

/** The value a setting has once its variables are filled in. Undefined when it uses none (or one has no value yet). */
export function fillSetting(p: ParamDef, raw: unknown, lookup0: Lookup, params?: Params): unknown {
  if (typeof raw !== 'string' || !takesVars(p)) return undefined;
  const keep = keepOf(p, params);
  // A variable that holds a NES value is used as the number it is, or as its text (see nesForSetting).
  const lookup: Lookup = (name) => { const r = lookup0(name); return r.found && isNesObject(r.value) ? { found: true, value: nesForSetting(r.value) } : r; };
  const parts = splitVars(raw, declared, keep);
  if (!parts.some((x) => x.variable)) return undefined;
  const known = parts.filter((x) => x.variable).every((x) => lookup(x.text).found);
  if (!known) return p.kind === 'number' ? p.default : undefined;
  if (p.kind === 'number') {
    // A number setting can be a whole expression: x * 2 + 1.
    const r = evaluateExpr(raw, { lookup: (n) => (keep.includes(n) ? { found: false, value: undefined } : lookup(n)) });
    return r.ok ? r.value : p.default;
  }
  const only = parts.length === 1 ? lookup(parts[0].text).value : undefined;
  if (parts.length === 1 && only !== undefined && typeof only !== 'string') return only;
  return parts.map((x) => (x.variable ? (() => { const v = lookup(x.text).value; return typeof v === 'string' ? v : toExactText(v); })() : x.text)).join('');
}

/** Every setting of a module that takes a variable, with its value filled in. */
export function fillSettings(def: ModuleDef, defs: ParamDef[], params: Params, lookup: Lookup): Params | undefined {
  let patch: Params | undefined;
  for (const p of defs) {
    const v = fillSetting(p, params[p.key], lookup, params);
    if (v !== undefined) (patch ??= {})[p.key] = v;
  }
  void def;
  return patch;
}
