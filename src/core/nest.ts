// Nesting for the Control Flow section. A Variables module can hold variables inside variables, an If / Else can hold an If / Else
// in any of its branches, and a While or For can hold loops that run inside every round of the loop around them, to any depth.
// Every nested item is named by a path of positions: "2" is the second item, "2_1" the first item inside it, "2_1_3" the third one inside that.
// The settings and pins of an item carry its path, so the structure is held in plain settings and needs no other storage.
import { countOf } from './logic';
import type { Params } from './types';

/** The most items one module holds, so a mistyped count can never freeze the page. */
export const MAX_ITEMS = 2000;

export interface NestItem {
  /** "2_1_3": the position of the item among its siblings, inside each parent. */
  path: string;
  depth: number;
  /** The path of the item this one is inside; empty at the top level. */
  parent: string;
  /** 1-based position among its siblings. */
  index: number;
}

/** A nested count (how many items sit inside one): 0 or more, no upper limit but the page's own. */
export const nestCount = (v: unknown): number => countOf(v, 0, 0);

/** Every item of a tree, parents before their children, in the order they read on the module. */
export function nestItems(rootCount: number, inside: (path: string) => number): NestItem[] {
  const out: NestItem[] = [];
  const walk = (parent: string, n: number, depth: number) => {
    for (let i = 1; i <= n && out.length < MAX_ITEMS; i++) {
      const path = parent ? `${parent}_${i}` : String(i);
      out.push({ path, depth, parent, index: i });
      walk(path, inside(path), depth + 1);
    }
  };
  walk('', rootCount, 0);
  return out;
}

/** The setting key of a loop's setting: the top loop keeps the plain key, a nested loop adds its path (`kind@1_2`). */
export const lk = (base: string, level: string): string => (level ? `${base}@${level}` : base);

// ---- Variables ----------------------------------------------------------------------------------------------

export const varCount = (p: Params) => countOf(p.vc, 1, 1);
export const defaultVarName = (index: number) => `var${index}`;
export const varItems = (p: Params): NestItem[] => nestItems(varCount(p), (path) => nestCount(p[`vs${path}`]));
const textOf = (p: Params, key: string, def: string) => { const v = p[key]; return typeof v === 'string' ? v : def; };

/** The names a Variables module defines: nested variables are written like `player.score`. */
export function variableNames(p: Params): { path: string; name: string; full: string }[] {
  const items = varItems(p);
  const full = new Map<string, string>();
  return items.map((it) => {
    const raw = textOf(p, `vn${it.path}`, defaultVarName(it.index)).trim();
    const name = raw || defaultVarName(it.index);
    const f = it.parent ? `${full.get(it.parent) ?? ''}.${name}` : name;
    full.set(it.path, f);
    return { path: it.path, name, full: f };
  });
}

// ---- If / Else ----------------------------------------------------------------------------------------------

export const branchCount = (p: Params) => countOf(p.bn, 1, 1);
export const branchItems = (p: Params): NestItem[] => nestItems(branchCount(p), (path) => nestCount(p[`bs${path}`]));

// ---- While / For --------------------------------------------------------------------------------------------

export const condCount = (p: Params, level = '') => countOf(p[lk('cn', level)], 1, 1);
/** The loops inside the top loop (and inside each other), parents first. */
export const loopItems = (p: Params): NestItem[] => nestItems(nestCount(p.ls), (path) => nestCount(p[`ls@${path}`]));
