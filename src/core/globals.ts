// Global variables. A variable defined in any Variables module can be used in any setting of any module (a number setting that holds
// `x`, a text setting that holds `Score: score`, a condition) — but only where the user chose it. Typing a name that matches a variable
// offers the variable as a suggestion; accepting it makes that name a *reference* in that setting, dismissing it leaves the name as
// the ordinary identifier it is (a symbol, a letter, a word). A name is never substituted merely because it matches.
// This file holds the names that are defined (so the editors can suggest them), the references the user made (stored with the
// module under `_ref`), and the rules that put a variable's value into a setting while the program runs.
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

const IDSTART = 'A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff';
const IDPART = IDSTART + '0-9';
/** A whole identifier: letters, digits and _ (not starting with a digit), `a.b` chains included. A scan takes the longest run, so `number` is never
 *  found inside `mynumber` or `number2` (each is one identifier of its own); a number glued to a name (2x, 3.5x) is still read as a product. */
const WORD = new RegExp(`[${IDSTART}][${IDPART}]*(?:\\.[${IDSTART}][${IDPART}]*)*`, 'g');

/** Every whole identifier in a text, with where it starts. */
export function identifiersOf(text: string): { name: string; at: number }[] {
  const out: { name: string; at: number }[] = [];
  for (const m of text.matchAll(WORD)) out.push({ name: m[0], at: m.index ?? 0 });
  return out;
}

/** One piece of a text: plain, or the name of a variable the user chose to reference. Used by the editors to highlight them, and by the runtime to fill them in. */
export interface Piece { text: string; variable: boolean }

/**
 * Split a text at the references to variables. `refs` are the names the user explicitly resolved as variables in this setting: a name that merely
 * matches a defined variable is plain text. A name followed by `(` is a function call, not a variable.
 */
export function splitVars(text: string, names: ReadonlySet<string> = declared, refs: readonly string[] = [], keep: readonly string[] = []): Piece[] {
  if (!text || names.size === 0 || refs.length === 0) return [{ text, variable: false }];
  const out: Piece[] = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    const at = m.index ?? 0;
    let name = m[0];
    // “a.b” where only “a” is a reference: the variable is “a”, and “.b” stays text.
    while (name && !(names.has(name) && refs.includes(name))) { const dot = name.lastIndexOf('.'); if (dot < 0) { name = ''; break; } name = name.slice(0, dot); }
    if (!name || keep.includes(name)) continue;
    if (/^\s*\(/.test(text.slice(at + name.length))) continue;
    if (at > last) out.push({ text: text.slice(last, at), variable: false });
    out.push({ text: name, variable: true });
    last = at + name.length;
  }
  if (last < text.length) out.push({ text: text.slice(last), variable: false });
  return out.length ? out : [{ text, variable: false }];
}

/** Does this setting text use a variable the user referenced? */
export const mentionsVar = (text: unknown, refs: readonly string[] = [], keep: readonly string[] = []): boolean =>
  typeof text === 'string' && declared.size > 0 && refs.length > 0 && splitVars(text, declared, refs, keep).some((p) => p.variable);

/** A setting that takes variables: a number or a text setting that isn't a variable's own definition. A list in `noVars` only names what stays out. */
export const takesVars = (p: ParamDef): boolean => (p.kind === 'number' || p.kind === 'text') && p.noVars !== true && !p.hidden;
/** A setting the user can reference variables in: one that takes them, or one whose module reads them itself (a condition). */
export const acceptsRefs = (p: ParamDef): boolean => (takesVars(p) || (p.kind === 'text' && !!p.ownVars && !p.hidden)) && !p.noSuggest;
/** The names a setting must leave alone: the ones its module fixes (the Equation's own x and t). */
export const keepOf = (p: ParamDef): readonly string[] => (Array.isArray(p.noVars) ? p.noVars : []);

// ---- explicit references ------------------------------------------------------------------------------------------------------------------
// The names the user resolved as variables in each setting are stored with the module, under `_ref`: { expr: ['score'] }. It is a property
// of the setting's text, not of the variable: a name that was never accepted stays plain text even when a variable of that name is created
// later, and a reference survives saving, copying, sharing and reloading. In one setting a name is either the variable or plain text.
export const REF_KEY = '_ref';
export type Refs = Record<string, string[]>;
const MAX_REFS = 64;

/** The names the user referenced in one setting of a module. */
export function refsOf(params: Params | undefined, key: string): string[] {
  const all = params?.[REF_KEY];
  const list = all && typeof all === 'object' && !Array.isArray(all) ? (all as Record<string, unknown>)[key] : undefined;
  return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string' && isVarName(x)) : [];
}

/** A stored `_ref` made safe (it comes from saved projects and imports, so it may be damaged or hostile). Undefined when nothing is left. */
export function cleanRefs(v: unknown): Refs | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const out: Refs = {};
  for (const [k, list] of Object.entries(v as Record<string, unknown>).slice(0, 200)) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype' || !Array.isArray(list)) continue;
    const names = [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length <= 60 && isVarName(x)))].slice(0, MAX_REFS);
    if (names.length) out[k] = names;
  }
  return Object.keys(out).length ? out : undefined;
}

/** The `_ref` value after making `name` a reference (or ordinary text again) in one setting. Undefined when none is left. */
export function setRef(params: Params, key: string, name: string, on: boolean): Refs | undefined {
  const all: Refs = { ...(cleanRefs(params[REF_KEY]) ?? {}) };
  const cur = new Set(all[key] ?? []);
  if (on) cur.add(name); else cur.delete(name);
  if (cur.size) all[key] = [...cur].slice(0, MAX_REFS); else delete all[key];
  return Object.keys(all).length ? all : undefined;
}

/** The `_ref` value with the references of one setting replaced by exactly `names` (what a structured editor holds). Undefined when none is left. */
export function replaceRefs(params: Params, key: string, names: readonly string[]): Refs | undefined {
  const all: Refs = { ...(cleanRefs(params[REF_KEY]) ?? {}) };
  const list = [...new Set(names.filter(isVarName))].slice(0, MAX_REFS);
  if (list.length) all[key] = list; else delete all[key];
  return Object.keys(all).length ? all : undefined;
}

/** Forget the references of a setting that its text no longer uses (the whole identifier, so `number` is not kept alive by `number2`),
 *  so typing the name again later offers the variable afresh. Null when nothing changes. */
export function pruneRefs(params: Params, key: string, text: string): Refs | undefined | null {
  const mine = refsOf(params, key);
  if (!mine.length) return null;
  const used = new Set(identifiersOf(text).map((x) => x.name));
  const keep = mine.filter((n) => used.has(n) || [...used].some((u) => u.startsWith(`${n}.`)));
  if (keep.length === mine.length) return null;
  return replaceRefs(params, key, keep);
}

/** Programs saved before references were explicit let every matching name through: this lists, for each setting that took variables, the names
 *  that used to resolve, so they stay references. Undefined when there are none. */
export function legacyRefs(defs: ParamDef[], params: Params, names: ReadonlySet<string>): Refs | undefined {
  const out: Refs = {};
  for (const p of defs) {
    if (!(takesVars(p) || (p.kind === 'text' && p.ownVars))) continue;
    const v = params[p.key];
    if (typeof v !== 'string' || !v) continue;
    const keep = keepOf(p);
    const used = [...new Set(splitVars(v, names, [...names], keep).filter((x) => x.variable).map((x) => x.text))];
    if (used.length) out[p.key] = used.slice(0, MAX_REFS);
  }
  return Object.keys(out).length ? out : undefined;
}

export type Lookup = (name: string) => { found: boolean; value: unknown };

/** The value a setting has once its referenced variables are filled in. Undefined when it references none (or one has no value yet). */
export function fillSetting(p: ParamDef, raw: unknown, lookup0: Lookup, params?: Params): unknown {
  if (typeof raw !== 'string' || !takesVars(p)) return undefined;
  const refs = params ? refsOf(params, p.key) : [];
  if (!refs.length) return undefined;
  const keep = keepOf(p);
  // A variable that holds a NES value is used as the number it is, or as its text (see nesForSetting).
  const lookup: Lookup = (name) => { const r = lookup0(name); return r.found && isNesObject(r.value) ? { found: true, value: nesForSetting(r.value) } : r; };
  const parts = splitVars(raw, declared, refs, keep);
  if (!parts.some((x) => x.variable)) return undefined;
  const known = parts.filter((x) => x.variable).every((x) => lookup(x.text).found);
  if (!known) return p.kind === 'number' ? p.default : undefined;
  if (p.kind === 'number') {
    // A number setting can be a whole expression: x * 2 + 1. Only the referenced names are looked up.
    const r = evaluateExpr(raw, { lookup: (n) => (refs.includes(n) && !keep.includes(n) ? lookup(n) : { found: false, value: undefined }) });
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
