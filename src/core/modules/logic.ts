import { refsOf } from '../globals';
import type { Ctx, ListStepper, ModuleDef, ParamDef, Params, PortDef } from '../types';
import { tr } from '../../i18n';
import { bol, dnum, inp, num, out, sel, txt } from './kit';
import { toBool } from '../util';
import { packDec } from '../decimal';
import {
  RELATIONS, VAR_TYPES, coerceVar, forValue, plain, readOperand, shortText, testRelation,
} from '../logic';
import { exprFace, testCondition, type Env } from '../condexpr';
import { isNesObject, nesFromEditor, nesPlain, nesRowOf, nesZero } from '../varnes';
import {
  branchCount, branchItems, condCount, defaultVarName, lk, loopItems, nestCount, varCount, varItems, variableNames, type NestItem,
} from '../nest';

export { branchCount, condCount, defaultVarName, varCount };

// The Control Flow section: Variables, If / Else, While and For.
//
// Like the Calculus Engine, every list in here is open-ended. A Variables module holds as many variables as you like, an If / Else as many
// branches, a While as many conditions. The number of each is itself a setting, changed with the + and − buttons on the module (or in the
// inspector), and it has no upper limit. Each row has its own pins: a variable has a pin to set it and a pin of its own to read it, a
// branch or condition has pins for the two values it compares, and every other setting has a setting pin as usual.
//
// Every one of them also nests, to any depth: a variable can hold variables, a branch can hold an If / Else of its own, a loop can hold loops
// that run inside each of its rounds. A nested item is named by its position ("2_1" is the first item inside the second), and its settings and
// pins carry that name (see ../nest.ts). A condition is an expression (x == 5 && y == 10) that can read any variable defined anywhere.

const lg = { category: 'Control Flow' as const, family: 'logic' as const };

const text = (p: Params, key: string, def: string) => { const v = p[key]; return typeof v === 'string' ? v : def; };
/** "2_1_3" as it reads in a label: 2.1.3 */
export const pathLabel = (path: string) => path.replace(/_/g, '.');
const nestedNum = (key: string, label: string, doc: string): ParamDef => ({ ...num(key, label, 0, 0, Infinity, 1, doc), pin: false, hideRange: true });

// ───────────────────────────── Variables ─────────────────────────────

/** A variable as it reads on the module: its own name, and for a variable inside another, the names of its parents in front (player.score). */
export const variableName = (p: Params, k: number | string) => {
  const segs = String(k).split('_');
  let acc = '';
  segs.forEach((seg, i) => {
    const idx = Number(seg), sub = segs.slice(0, i + 1).join('_');
    const name = text(p, `vn${sub}`, defaultVarName(idx)).trim();
    const label = i === 0 ? (!name || name === defaultVarName(idx) ? tr('Variable {n}', { n: idx }) : name) : name || defaultVarName(idx);
    acc = i === 0 ? label : `${acc}.${label}`;
  });
  return acc;
};
const varName = variableName;

function variableParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [
    { ...num('vc', 'Variables', 1, 1, Infinity, 1, 'How many variables the module holds: any number, 1 or more. Each one gets its own pins. Use the + and − buttons on the module or type a number here. Removing a variable removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (const it of varItems(p)) {
    const k = pathLabel(it.path);
    list.push({ ...txt(`vn${it.path}`, `Name of variable ${k}`, defaultVarName(it.index), 'The name of the variable. It labels the variable’s pins and its row on the module. It’s only a name, so two variables may even share one. Every variable is global: type its name in any setting, in any module, to use its value there.', { maxLength: 60 }), noVars: true, noSuggest: true });
    list.push({ ...sel(`vt${it.path}`, `Type of variable ${k}`, 'auto', VAR_TYPES, 'What the variable holds. Automatic reads what is typed (5 is a number, true is a boolean, anything else is text) and keeps the type of every signal that arrives. The other types turn everything that arrives into that type.'), pin: false });
    // A Math (NES) variable is written in the NES editor (the same editor as the Equation module) and keeps its structure in a hidden companion setting.
    const isNes = p[`vt${it.path}`] === 'nes';
    list.push({ ...txt(`vv${it.path}`, `Starting value of variable ${k}`, '0', isNes ? 'The value the variable has when the program starts and after a reset, written as mathematics in the NES editor: a fraction, a root, a matrix, a vector, units… It stays a structured value, so a matrix is still a matrix wherever it goes. Changing it, here or with a signal on its pin, sets the variable to the new value.' : 'The value the variable has when the program starts and after a reset. Changing it, here or with a signal on its pin, sets the variable to the new value.', { maxLength: isNes ? 6000 : 2000 }), noVars: true, noSuggest: true, ...(isNes ? { nesKey: `vx${it.path}`, pinType: 'nes' as const } : {}) } as ParamDef);
    list.push({ ...txt(`vx${it.path}`, `Structure of variable ${k}`, '', 'The structured form (NES) of the starting value, kept next to its text so a saved project remembers fractions, matrices and roots exactly. It is only used while it agrees with the text, and it is kept when the type is changed away from Math (NES) and back.', { maxLength: 400000 }), hidden: true, noVars: true });
    list.push(nestedNum(`vs${it.path}`, `Variables inside variable ${k}`, 'How many variables sit inside this one (0 for none). Each gets its own pins and settings, and is used by its full name, like player.score.'));
  }
  return list;
}

function variablePorts(p: Params): { inputs: PortDef[]; outputs: PortDef[] } {
  const inputs: PortDef[] = [], outputs: PortDef[] = [];
  varItems(p).forEach((it) => {
    const name = varName(p, it.path);
    inputs.push(inp(`set${it.path}`, tr('Set {name}', { name }), 'any', tr('Every value that arrives is stored in this variable (turned into its type first). The variable keeps it until something else is set.'), 'top', true));
    outputs.push(out(`v${it.path}`, name, 'any', tr('The value of this variable. It’s sent when the program starts and every time the variable changes.'), 'right'));
  });
  return { inputs, outputs };
}

const variables: ModuleDef = {
  ...lg, type: 'logic-variables', name: 'Variables', caption: 'Variables', glyph: 'x=', size: 'square', source: true, delaying: true,
  keywords: 'variable variables set get store assign value memory name let var state data hold remember global nested scope',
  inputs: [inp('reset', 'Reset', 'any', 'Each arriving true value puts every variable back to its starting value.', 'left', true)],
  outputs: [out('all', 'All variables', 'data', 'The values of all the variables, as a list in the same order as the variables.', 'right')],
  params: variableParams({}),
  dynamicParams: (p) => variableParams(p),
  dynamicPorts: variablePorts,
  steppers: [{ key: 'vc', glyph: 'x', label: 'Variables', less: 'Remove the last variable and its pins', more: 'Add a variable with pins of its own', min: 1 }],
  run(c) {
    const s = c.state, items = varItems(c.params);
    s.vals ??= {}; s.init ??= {};
    const types: Record<string, string> = {};
    for (const it of items) {
      const k = it.path;
      const type = c.str(`vt${k}`), start = c.str(`vv${k}`), json = type === 'nes' ? c.str(`vx${k}`) : '', key = `${type}\u0000${start}\u0000${json}`;
      types[k] = type;
      if (s.init[k] !== key) {
        s.init[k] = key;
        s.vals[k] = startValue(c, k, type, start, json);
      }
    }
    if (c.has('reset') && c.changed('reset') && toBool(c.get('reset'))) for (const it of items) s.vals[it.path] = startValue(c, it.path, types[it.path], c.str(`vv${it.path}`), types[it.path] === 'nes' ? c.str(`vx${it.path}`) : '');
    const hit: Record<string, boolean> = {};
    for (const it of items) {
      const k = it.path;
      if (!c.has(`set${k}`) || !c.changed(`set${k}`)) continue;
      const v = coerceVar(c.get(`set${k}`), types[k]);
      if (v === undefined) { c.warn(`Variable “${varName(c.params, k)}” can’t hold that value as a ${types[k] === 'number' ? 'number' : types[k] === 'nes' ? 'math value' : 'type'}, so it keeps its value.`); continue; }
      s.vals[k] = v; hit[k] = true;
    }
    const rows: { name: string; text: string; kind: string; depth: number; nes?: unknown }[] = [];
    const all: unknown[] = [];
    for (const it of items) {
      const v = s.vals[it.path];
      c.emit(`v${it.path}`, v, c.strength, !!hit[it.path]);
      all.push(v);
      if (rows.length < 12) {
        // a NES value goes to the face as its expression, so the face draws it as mathematics (not as text)
        const row = isNesObject(v) ? nesRowOf(v) : undefined;
        rows.push({ name: varName(c.params, it.path), text: row ? shortText(nesPlain(v), 24) : shortText(v, 12), kind: row ? 'nes' : typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? 'text' : Array.isArray(v) ? 'list' : 'num', depth: it.depth, ...(row ? { nes: row } : {}) });
      }
    }
    c.emit('all', all);
    // Global: every module in the program can now read these by name.
    // When two variables share a name the first one defined is the one by that name (the others are still read by their own pins).
    const seenName = new Set<string>();
    c.setVars(variableNames(c.params).filter((v) => !seenName.has(v.full) && !!seenName.add(v.full)).map((v) => [v.full, s.vals[v.path]] as [string, unknown]));
    c.view({ rows, count: items.length });
  },
  doc: {
    summary: 'Holds any number of named variables: values you can set, read and reset while the program runs.',
    runtime: 'Each variable has a name, a type and a starting value, and its own pins: Set (every value that arrives is stored) and an output that carries its value. Hover over or select the module and use the + and − buttons to add or remove a variable. There is no limit to how many it holds. The variable keeps its value until something sets it again, so a variable is how a program remembers. Wire a variable through an Adder and back into its own Set pin to count, or use it with a While loop to keep a running total. Reset puts every variable back to its starting value, and the All variables output lists them all. Automatic type reads what is typed (5 is a number, true is a boolean) and keeps the type of whatever arrives. A Number, Text or True / false variable turns everything that arrives into that type. The module counts as state, so feedback loops through it are allowed.',
    errors: ['A Number variable that receives something that isn’t a number keeps its value and shows a warning.'],
    examples: ['A variable named score with the starting value 0: wire a Counter’s output into its Set pin and every point you score is remembered.', 'Two variables, x and y: a While loop sets x to x + 1 until x reaches 10.'],
  },
};

function startValue(c: Ctx, k: string, type: string, start: string, json = ''): unknown {
  if (type === 'nes') {
    const n = nesFromEditor(start, json);
    if (n) return n;
    c.warn(`The starting value of variable “${varName(c.params, k)}” is empty, so it starts at 0.`);
    return nesZero();
  }
  const v = coerceVar(start, type);
  if (v !== undefined) return v;
  c.warn(`The starting value of variable “${varName(c.params, k)}” isn’t a number, so it starts at 0.`);
  return 0;
}

// ───────────────────────────── conditions, shared by If / Else and While ─────────────────────────────

const REL_DOC = 'How the left and the right value are compared. Numbers are compared digit for digit, true and false as booleans, and anything else as text. The last three look only at the left value.';
const EXPR = 'expr';
/** The relations a test can use. The first one reads a whole expression, like x == 5 && y == 10, instead of a left value, a relation and a right value. */
const TEST_RELATIONS: [string, string][] = [[EXPR, 'Expression (x == 5 && y == 10)'], ...RELATIONS];
const COND_DOC = 'A condition written like an equation, for example x == 5 && y == 10. It can use the name of any variable defined in any module, the two pins of this test as left and right, numbers, text in quotes, true and false. Compare with == != < > <= >=, combine with && (and) || (or) ! (not), xor, nand, nor and xnor, calculate with + − * / % ^, and call abs(), min(), max(), contains(), len() and more.';
const relationOf = (p: Params, key: string) => (typeof p[key] === 'string' ? (p[key] as string) : EXPR);

/** One test: either a left value, a relation and a right value, or one expression. `sfx` names the row (the branch path, or the condition number). */
function testParams(p: Params, pre: string, sfx: string, what: string): ParamDef[] {
  const isExpr = relationOf(p, `${pre}o${sfx}`) === EXPR;
  return [
    { ...txt(`${pre}a${sfx}`, `${what}: left value`, '', 'The left value, used when nothing is connected to its pin. Type a number, text, true or false.', { maxLength: 400, placeholder: 'x' }), pin: false, hidden: isExpr },
    sel(`${pre}o${sfx}`, `${what}: relation`, EXPR, TEST_RELATIONS, REL_DOC),
    { ...txt(`${pre}e${sfx}`, `${what}: condition`, '', COND_DOC, { maxLength: 400, placeholder: 'x == 5 && y == 10' }), pin: false, noVars: true, ownVars: true, hidden: !isExpr },
    { ...txt(`${pre}b${sfx}`, `${what}: right value`, '0', 'The right value, used when nothing is connected to its pin. Type a number, text, true or false.', { maxLength: 400, placeholder: '0' }), pin: false, hidden: isExpr },
  ];
}

function operandPins(pre: string, sfx: string, name: string): PortDef[] {
  return [
    inp(`${pre}a${sfx}`, tr('{name} · left', { name }), 'any', tr('The left value of this test. While nothing is connected, the typed left value is used.'), 'left', true),
    inp(`${pre}b${sfx}`, tr('{name} · right', { name }), 'any', tr('The right value of this test. While nothing is connected, the typed right value is used.'), 'left', true),
  ];
}

/** The two values of a simple test: the signal on its pin, or else the typed text. */
function operands(c: Ctx, pre: string, sfx: string): { a: unknown; b: unknown; op: string; aPin: boolean; bPin: boolean } {
  const aPin = c.has(`${pre}a${sfx}`), bPin = c.has(`${pre}b${sfx}`);
  const a = aPin ? c.get(`${pre}a${sfx}`) : (c.str(`${pre}a${sfx}`) === '' ? undefined : readOperand(c.str(`${pre}a${sfx}`)));
  const b = bPin ? c.get(`${pre}b${sfx}`) : readOperand(c.str(`${pre}b${sfx}`));
  return { a, b, op: c.str(`${pre}o${sfx}`), aPin, bPin };
}

interface TestResult { ok: boolean; a: unknown; b: unknown; op: string; expr: string }

/** Work out one test, whichever way it is written. An expression reads global variables, and `left` and `right` are the pins of the test. */
function testRow(c: Ctx, pre: string, sfx: string): TestResult {
  const op = c.str(`${pre}o${sfx}`);
  if (op === EXPR) {
    const aPin = c.has(`${pre}a${sfx}`), bPin = c.has(`${pre}b${sfx}`);
    const a = aPin ? c.get(`${pre}a${sfx}`) : undefined, b = bPin ? c.get(`${pre}b${sfx}`) : undefined;
    const expr = c.str(`${pre}e${sfx}`);
    c.watchVars();
    // Only the variables the user referenced in this condition are read; any other name is an ordinary identifier (it has no value).
    const refs = refsOf(c.params, `${pre}e${sfx}`);
    const env: Env = { lookup: (name) => (name === 'left' ? { found: aPin, value: a } : name === 'right' ? { found: bPin, value: b } : refs.includes(name) ? c.getVar(name) : { found: false, value: undefined }) };
    const r = testCondition(expr, env);
    if (r.error) c.warn(`“${exprFace(expr, 40)}”: ${r.error}`);
    return { ok: r.holds, a, b, op, expr };
  }
  const o = operands(c, pre, sfx);
  let ok = false;
  try { ok = testRelation(o.a, o.b, o.op); } catch { ok = false; }
  return { ok, a: o.a, b: o.b, op: o.op, expr: '' };
}

/** The pieces of a test shown on the face; the relation is translated at render time when the language changes. */
function testParts(o: TestResult, left: string, right: string): { left?: string; op?: string; right?: string; test?: string } {
  if (o.op === EXPR) return { test: exprFace(o.expr) || '…' };
  return {
    left: o.a === undefined ? left || '…' : shortText(o.a, 9),
    op: o.op,
    right: o.b === undefined ? right || '…' : shortText(o.b, 9),
  };
}

/** Programs saved before conditions could be expressions have a left value and a right value: they keep reading them as a simple test. */
function keepSimpleTests(raw: Params, pre: string, rows: string[]): Params {
  let out = raw;
  for (const sfx of rows) {
    if (raw[`${pre}o${sfx}`] === undefined && (raw[`${pre}a${sfx}`] !== undefined || raw[`${pre}b${sfx}`] !== undefined)) out = { ...out, [`${pre}o${sfx}`]: 'gt' };
  }
  return out;
}

// ───────────────────────────── If / Else ─────────────────────────────

const parentOf = (path: string) => (path.includes('_') ? path.slice(0, path.lastIndexOf('_')) : '');
const lastIndex = (path: string) => Number(path.slice(path.lastIndexOf('_') + 1));
/** A branch as it reads on the module and its pins; one inside another reads with its parents in front (If › Else if 2). */
export const branchName = (p: Params, path: string): string => {
  const own = text(p, `bl${path}`, '').trim();
  const k = lastIndex(path);
  const base = own || (k === 1 ? tr('If') : p.mode === 'all' ? tr('If {n}', { n: k }) : tr('Else if {n}', { n: k }));
  const up = parentOf(path);
  return up ? `${branchName(p, up)} › ${base}` : base;
};

function ifParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [
    sel('mode', 'When several are true', 'first', [['first', 'First one only (else if)'], ['all', 'Every one (separate ifs)']], 'First one only works like if … else if … else: the branches are tried in order and the first whose test holds gets the value. Every one lets every branch whose test holds get it.'),
    { ...num('bn', 'Branches', 1, 1, Infinity, 1, 'How many branches (if, else if, else if …) the module holds: any number, 1 or more. Each one gets its own test, its own pins and its own output. Use the + and − buttons on the module or type a number here. Removing a branch removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (const it of branchItems(p)) {
    const k = pathLabel(it.path);
    list.push({ ...txt(`bl${it.path}`, `Name of branch ${k}`, '', 'What the branch is called on the module and its pins. Leave it empty for If, Else if 2, Else if 3 and so on.', { maxLength: 40, placeholder: it.index === 1 ? 'If' : 'Else if' }), pin: false });
    list.push(...testParams(p, 'b', it.path, `Branch ${k}`));
    list.push(nestedNum(`bs${it.path}`, `Branches inside branch ${k}`, 'How many branches sit inside this one (0 for none). They are only tried while this branch’s test holds, so this is an If / Else inside an If / Else, to any depth. Each gets its own test, pins and output, and the branch gets an Else output of its own.'));
  }
  list.push(bol('else', 'Else branch', true, 'Adds an Else output. It gets the value when none of the branches has a test that holds.'));
  return list;
}

function ifPorts(p: Params): { inputs: PortDef[]; outputs: PortDef[] } {
  const inputs: PortDef[] = [], outputs: PortDef[] = [];
  const items = branchItems(p);
  items.forEach((it) => {
    const name = branchName(p, it.path);
    inputs.push(...operandPins('b', it.path, name));
    outputs.push(out(`o${it.path}`, name, 'any', tr('Gets the value while this branch’s test holds (and no earlier branch took it, unless every branch may). It’s empty otherwise.'), 'right'));
  });
  // A branch with branches inside it has an Else of its own: it gets the value while the branch holds but none of the ones inside it does.
  for (const it of items) {
    if (nestCount(p[`bs${it.path}`]) > 0) outputs.push(out(`else${it.path}`, tr('{name} · Else', { name: branchName(p, it.path) }), 'any', tr('Gets the value while this branch’s test holds but none of the branches inside it does. It’s empty otherwise.'), 'right'));
  }
  if (p.else !== false) outputs.push(out('else', tr('Else'), 'any', tr('Gets the value while none of the branches has a test that holds. It’s empty otherwise.'), 'right'));
  outputs.push(out('index', tr('Branch number'), 'num', tr('Which branch took the value: 1 for the first, 2 for the second and so on, or 0 when it went to Else or nowhere.'), 'right'));
  outputs.push(out('matched', tr('Matched'), 'bool', tr('True while at least one branch has a test that holds.'), 'right'));
  return { inputs, outputs };
}

const ifElse: ModuleDef = {
  ...lg, type: 'logic-if', name: 'If / Else', caption: 'If / Else', glyph: '?', size: 'square',
  keywords: 'if else elseif conditional condition branch decision choose switch case test when then otherwise compare nested expression and or not',
  inputs: [inp('in', 'Value', 'any', 'The value to send to the branch that wins. If nothing is connected, the winning branch sends its left value (Else sends the first branch’s left value), or true if there is none.', 'top', true)],
  outputs: [],
  params: ifParams({}),
  dynamicParams: (p) => ifParams(p),
  dynamicPorts: ifPorts,
  migrate: (raw) => keepSimpleTests(raw, 'b', branchItems(raw).map((it) => it.path)),
  steppers: [{ key: 'bn', glyph: '?', label: 'Branches', less: 'Remove the last branch and its pins', more: 'Add a branch with pins of its own', min: 1 }],
  run(c) {
    const p = c.params, items = branchItems(p), all = p.mode === 'all';
    const kids = new Map<string, string[]>();
    for (const it of items) kids.set(it.parent, [...(kids.get(it.parent) ?? []), it.path]);
    const rows: { name: string; depth: number; hit: boolean; left?: string; op?: string; right?: string; test?: string }[] = [];
    const taken = new Set<string>(), lefts: Record<string, unknown> = {}, none = new Map<string, boolean>();
    const depth = new Map(items.map((it) => [it.path, it.depth]));
    const shown: { path: string; r: TestResult }[] = [];
    // A branch inside another is only tried while the one around it holds (every test is still worked out, for the face).
    const group = (parent: string, open: boolean) => {
      let n = 0;
      for (const path of kids.get(parent) ?? []) {
        const r = testRow(c, 'b', path);
        lefts[path] = r.a;
        if (open && r.ok && (all || n === 0)) { taken.add(path); n++; }
        shown.push({ path, r });
        group(path, taken.has(path));
      }
      none.set(parent, open && n === 0);
    };
    group('', true);
    const send = (path: string) => { const v = c.has('in') ? c.get('in') : lefts[path || '1']; return v !== undefined && v !== '' ? v : true; };
    const ev = c.changed('in');
    for (const it of items) {
      c.emit(`o${it.path}`, taken.has(it.path) ? send(it.path) : undefined, c.strength, ev);
      if (nestCount(p[`bs${it.path}`]) > 0) c.emit(`else${it.path}`, none.get(it.path) ? send(it.path) : undefined, c.strength, ev);
    }
    const rootNone = none.get('') === true;
    if (p.else !== false) c.emit('else', rootNone ? send('') : undefined, c.strength, ev);
    const top = (kids.get('') ?? []).find((path) => taken.has(path));
    c.emit('index', top ? lastIndex(top) : 0);
    c.emit('matched', !rootNone);
    for (const { path, r } of shown) if (rows.length < 12) rows.push({ name: branchName(p, path), depth: depth.get(path) ?? 0, ...testParts(r, c.str(`ba${path}`), c.str(`bb${path}`)), hit: taken.has(path) });
    c.view({ rows, count: items.length, none: rootNone, else: p.else !== false });
  },
  doc: {
    summary: 'If this, then that, else something else: tests as many branches as you like and sends the value to the one that holds.',
    runtime: 'Each branch compares a left value with a right value (=, ≠, >, <, ≥, ≤, contains, starts with, ends with, is true, is false, is empty). A value comes from the branch’s pin, or from the text typed in the inspector when nothing is connected. The branches are tried in order. By default the first one whose test holds gets the value, like if … else if … else, and the module sends nothing to the others. Switch the mode to Every one and every branch whose test holds gets it. When no branch holds, the Else output gets it (turn Else off to drop it). The value is the Value input if something is connected, otherwise the winning branch’s left value (for Else, the first branch’s left value). Branch number says which branch won (0 for Else). Hover over or select the module and use the + and − buttons to add or remove a branch. There is no limit to how many it holds, and each branch can be named. Anything you want to test with more than one comparison can be built from several If / Else modules, or from Compare and Combine.',
    errors: ['A branch whose two values can’t be compared as numbers is compared as text.'],
    examples: ['Temperature wired into the left pin of branch 1 with “>” and 30, branch 2 with “>” and 20: hot, warm, and Else for cold.', 'Mode Every one with three branches: every test that holds fires its output at once.'],
  },
};

// ───────────────────────────── loops ─────────────────────────────

const LOOP_OUTPUTS = (what: string): PortDef[] => [
  out('body', 'Each loop', 'any', what, 'bottom'),
  out('index', 'Loop number', 'num', 'How many times the loop has gone round: 1 on the first loop, 2 on the second and so on.', 'right'),
  out('running', 'Running', 'bool', 'True while the loop is going round.', 'right'),
  out('done', 'Done', 'any', 'Sent when the loop ends, with the number of times it went round.', 'right'),
];
const LOOP_INPUTS = (): PortDef[] => [
  inp('start', 'Start', 'any', 'Each arriving true value starts the loop from the beginning (or starts it again).', 'top', true),
  inp('stop', 'Stop', 'any', 'Each arriving true value ends the loop at once, like break.', 'left', true),
];
const LOOP_SETTINGS = (): ParamDef[] => [
  bol('auto', 'Start with the program', true, 'Start the loop by itself when the program starts. Turn it off to start it only with a signal on Start.'),
  num('pace', 'Time per loop', 0, 0, 86400000, 10, 'How long each time round takes, in simulation time. 0 means one loop on every tick. A loop never blocks the program: it goes round once per time step so that the rest of the program keeps running.', 'ms'),
];
const STATE = 'idle';

/** The outputs of the loops nested inside the top loop: each has its own Each loop, Loop number and Done. */
function nestedOutputs(p: Params, what: string): PortDef[] {
  return loopItems(p).flatMap((it) => {
    const name = tr('Nested loop {n}', { n: pathLabel(it.path) });
    return [
      out(`body@${it.path}`, tr('{name} · Each loop', { name }), 'any', tr(what), 'bottom'),
      out(`index@${it.path}`, tr('{name} · Loop number', { name }), 'num', tr('How many times the loop has gone round: 1 on the first loop, 2 on the second and so on.'), 'right'),
      out(`done@${it.path}`, tr('{name} · Done', { name }), 'any', tr('Sent when the loop ends, with the number of times it went round.'), 'right'),
    ];
  });
}
const NESTED_LOOPS_DOC = 'How many loops run inside this one (0 for none). Every time this loop goes round, each loop inside it runs through all of its own rounds first, then this loop goes on to its next round: a loop inside a loop, to any depth. Each nested loop has its own settings and its own Each loop, Loop number and Done outputs.';
const nestedLoops = (level: string): ParamDef => nestedNum(lk('ls', level), level ? `Nested loop ${pathLabel(level)}: Loops inside` : 'Loops inside', NESTED_LOOPS_DOC);
/** parent → the loops directly inside it ('' is the top loop). */
function loopKids(items: NestItem[]): Map<string, string[]> {
  const kids = new Map<string, string[]>();
  for (const it of items) kids.set(it.parent, [...(kids.get(it.parent) ?? []), it.path]);
  return kids;
}

type LoopStep = { go: true; value: unknown } | { go: false; why: 'done' | 'limit' };
interface LoopSpec {
  kids: Map<string, string[]>;
  /** Does this loop (the top one is '') go round once more? `iter` is how many times it has gone round so far. */
  decide(path: string, iter: number): LoopStep;
  /** The most times this loop goes round (0: no limit). */
  limit(path: string): number;
}
interface Frame { path: string; iter: number; phase: 'check' | 'kids'; ci: number }

/**
 * The loop machine shared by While and For: Start begins it, Stop ends it, and every `pace` it takes one step. A step is one round of the
 * loop that is going, or the start or the end of a loop nested inside it. A nested loop runs through all its rounds each time the loop
 * around it has gone round, then the outer loop goes on. With no nested loops this is the plain loop: one round per step.
 */
function loop(c: Ctx, spec: LoopSpec, extraView: Record<string, unknown>) {
  const s = c.state;
  s.iter ??= 0; s.running ??= false; s.mode ??= STATE; s.next ??= 0; s.stack ??= []; s.iters ??= {};
  const start = c.has('start') && c.changed('start') && toBool(c.get('start'));
  const stop = c.has('stop') && c.changed('stop') && toBool(c.get('stop'));
  const nested = [...spec.kids.values()].flat();
  let began = false;
  if (!s.booted) { s.booted = true; if (c.bool('auto')) began = true; }
  const finish = (why: string) => {
    s.running = false; s.mode = why; s.stack = [];
    c.emit('body', undefined);
    for (const L of nested) c.emit(`body@${L}`, undefined);
    c.emit('done', s.iter, c.strength, true);
  };
  if (stop && s.running) finish('stopped');
  else if (start || began) { s.running = true; s.iter = 0; s.iters = {}; s.next = c.time; s.mode = 'running'; s.stack = [{ path: '', iter: 0, phase: 'check', ci: 0 } as Frame]; began = true; }
  if (s.running && c.time >= s.next - 1e-6) {
    const ms = Math.max(c.num('pace'), c.tickMs);
    const f: Frame = s.stack[s.stack.length - 1] ?? { path: '', iter: s.iter, phase: 'check', ci: 0 };
    const kids = spec.kids.get(f.path) ?? [];
    if (f.phase === 'kids' && f.ci < kids.length) {
      // The loop around has gone round: now the next loop inside it starts.
      const kid = kids[f.ci++];
      s.stack.push({ path: kid, iter: 0, phase: 'check', ci: 0 } as Frame);
      s.iters[kid] = 0;
      s.next = c.time + ms;
      c.wake(ms);
    } else {
      const step = spec.decide(f.path, f.iter);
      const lim = spec.limit(f.path);
      const end = !step.go ? step.why : lim > 0 && f.iter >= lim ? 'limit' : '';
      if (end) {
        if (f.path === '') finish(end);
        else {
          c.emit(`body@${f.path}`, undefined);
          c.emit(`done@${f.path}`, f.iter, c.strength, true);
          s.stack.pop();
          s.next = c.time + ms;
          c.wake(ms);
        }
      } else if (step.go) {
        f.iter++;
        if (f.path === '') s.iter = f.iter; else s.iters[f.path] = f.iter;
        c.emit(f.path ? `body@${f.path}` : 'body', step.value, c.strength, true);
        f.phase = 'kids'; f.ci = 0;
        s.next = c.time + ms;
        c.wake(ms);
      }
    }
  }
  c.emit('index', s.iter);
  c.emit('running', s.running);
  for (const L of nested) c.emit(`index@${L}`, s.iters[L] ?? 0);
  c.view({ state: s.mode, iter: s.iter, depth: Math.max(0, s.stack.length - 1), nested: nested.length, ...extraView });
}

// ───────────────────────────── While ─────────────────────────────

const condName = (k: number, level = '') => (level ? tr('Nested loop {n} · Condition {k}', { n: pathLabel(level), k }) : tr('Condition {n}', { n: k }));
const condSfx = (k: number, level: string) => (level ? `${k}@${level}` : String(k));

/** The settings of one While loop: the top one ('') or one nested inside it. */
function whileLevel(p: Params, level: string): ParamDef[] {
  const lab = (l: string) => (level ? `Nested loop ${pathLabel(level)}: ${l}` : l);
  const list: ParamDef[] = [
    sel(lk('kind', level), lab('Loop'), 'while', [['while', 'Repeat while true'], ['until', 'Repeat until true']], 'While keeps going round as long as the conditions hold and stops when they stop holding. Until does the opposite: it keeps going round until the conditions hold.'),
    sel(lk('join', level), lab('Conditions must be'), 'all', [['all', 'All true'], ['any', 'At least one true'], ['none', 'None true']], 'How the conditions are put together into one answer: every one has to hold, at least one has to hold, or none of them may hold.'),
    { ...num(lk('cn', level), lab('Conditions'), 1, 1, Infinity, 1, 'How many conditions the loop checks: any number, 1 or more. Each one gets its own pins. Use the + and − buttons on the module or type a number here. Removing a condition removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (let k = 1; k <= condCount(p, level); k++) list.push(...testParams(p, 'c', condSfx(k, level), level ? `Nested loop ${pathLabel(level)} · Condition ${k}` : `Condition ${k}`));
  list.push(bol(lk('once', level), lab('Always go round once'), false, 'Go round at least one time even if the conditions say to stop straight away, like do … while.'));
  return list;
}

function whileParams(p: Params): ParamDef[] {
  const list: ParamDef[] = whileLevel(p, '');
  list.push(...LOOP_SETTINGS());
  list.push({ ...num('limit', 'Most loops', 0, 0, Infinity, 1, 'A safety stop that you can choose: the loop ends after this many times round. 0 means no limit at all.'), hideRange: true });
  list.push(nestedLoops(''));
  for (const it of loopItems(p)) {
    list.push(...whileLevel(p, it.path));
    list.push({ ...num(lk('limit', it.path), `Nested loop ${pathLabel(it.path)}: Most loops`, 0, 0, Infinity, 1, 'A safety stop that you can choose: the loop ends after this many times round. 0 means no limit at all.'), hideRange: true });
    list.push(nestedLoops(it.path));
  }
  return list;
}

const WHILE_WHAT = 'Sent on every loop, with the loop number. Wire it to whatever should happen each time round.';

function whilePorts(p: Params): { inputs: PortDef[]; outputs: PortDef[] } {
  const inputs: PortDef[] = [];
  for (const level of ['', ...loopItems(p).map((it) => it.path)]) {
    for (let k = 1; k <= condCount(p, level); k++) inputs.push(...operandPins('c', condSfx(k, level), condName(k, level)));
  }
  return { inputs, outputs: nestedOutputs(p, WHILE_WHAT) };
}

const whileLoop: ModuleDef = {
  ...lg, type: 'logic-while', name: 'While', caption: 'While Loop', glyph: '↻', size: 'square', source: true, delaying: true,
  keywords: 'while until loop repeat iterate do cycle again condition keep going break continue nested expression',
  inputs: LOOP_INPUTS(),
  outputs: LOOP_OUTPUTS(WHILE_WHAT),
  params: whileParams({}),
  dynamicParams: (p) => whileParams(p),
  dynamicPorts: whilePorts,
  migrate: (raw) => keepSimpleTests(raw, 'c', Array.from({ length: condCount(raw) }, (_, i) => String(i + 1))),
  steppers: [{ key: 'cn', glyph: '?', label: 'Conditions', less: 'Remove the last condition and its pins', more: 'Add a condition with pins of its own', min: 1 }],
  run(c) {
    const p = c.params, items = loopItems(p);
    const keep: Record<string, boolean> = {};
    const rows: { left?: string; op?: string; right?: string; test?: string; hit: boolean }[] = [];
    let rootCond = false;
    for (const level of ['', ...items.map((it) => it.path)]) {
      const n = condCount(p, level), join = c.str(lk('join', level)), until = c.str(lk('kind', level)) === 'until';
      let holds = 0;
      for (let k = 1; k <= n; k++) {
        const o = testRow(c, 'c', condSfx(k, level));
        if (o.ok) holds++;
        if (!level && rows.length < 6) rows.push({ ...testParts(o, c.str(`ca${k}`), c.str(`cb${k}`)), hit: o.ok });
      }
      const cond = join === 'any' ? holds > 0 : join === 'none' ? holds === 0 : holds === n;
      if (!level) rootCond = cond;
      keep[level] = until ? !cond : cond;
    }
    const n0 = condCount(p), until0 = c.str('kind') === 'until';
    loop(c, {
      kids: loopKids(items),
      decide: (path, iter) => (path in keep && (keep[path] || (iter === 0 && c.bool(lk('once', path)))) ? { go: true, value: iter + 1 } : { go: false, why: 'done' }),
      limit: (path) => (path in keep ? c.num(lk('limit', path)) : 0),
    }, { rows, count: n0, cond: rootCond, until: until0 });
  },
  doc: {
    summary: 'Repeats while its conditions hold, as many conditions as you like. Until, break and do … while are settings.',
    runtime: 'Each condition compares a left value with a right value, each from its pin or from the text typed in the inspector, and the conditions are put together as All true, At least one true or None true. The loop starts when the program starts (or with a signal on Start, which also starts it again) and goes round once per Time per loop: every tick when that is 0. On every loop the Each loop output sends the loop number. Before each loop the conditions are checked again with the values they have at that moment, so something in the loop (a variable that is set, a counter that counts) can change the answer. When they stop holding, the loop ends and Done sends the number of loops. Until turns the test round, Always go round once makes it a do … while, and Stop ends the loop at once. Most loops is an optional safety stop (0 means none). Because the loop goes round in simulation time, it never freezes the program, and a loop that never ends simply keeps running until you press Stop. Hover over or select the module and use the + and − buttons to add or remove a condition. There is no limit to how many it holds.',
    errors: ['A loop whose conditions always hold never ends by itself. Use Stop, or set Most loops.', 'Values travel back to the conditions through the wires, so when the loop body feeds them through several modules in a ring, give each loop enough Time per loop for the change to arrive.'],
    examples: ['A variable x starts at 0. While x < 5, each loop adds 1 to x through an Adder wired back into the variable: five loops, then Done.', 'Two conditions with All true: keep going while the battery is above 10 and the door is closed.'],
  },
};

// ───────────────────────────── For ─────────────────────────────

/** The settings of one For loop: the top one ('') or one nested inside it. */
function forLevel(level: string): ParamDef[] {
  const lab = (l: string) => (level ? `Nested loop ${pathLabel(level)}: ${l}` : l);
  return [
    dnum(lk('from', level), lab('Count from'), 1, -1e9, 1e9, 1, 'The value the count starts at.'),
    dnum(lk('to', level), lab('Count to'), 10, -1e9, 1e9, 1, 'The value the count stops at. It’s included when the steps land on it. If it is below Count from, the loop counts down.'),
    dnum(lk('step', level), lab('Step'), 1, 0, 1e9, 1, 'How much the count moves each time. It’s a size, not a direction: the loop goes up or down depending on Count from and Count to. It can’t be 0.'),
  ];
}
function forParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [...forLevel(''), ...LOOP_SETTINGS(), nestedLoops('')];
  for (const it of loopItems(p)) list.push(...forLevel(it.path), nestedLoops(it.path));
  return list;
}
const FOR_WHAT = 'Sent on every loop, with the counting value: the value it starts at, then one step further, then two steps further and so on.';

const forLoop: ModuleDef = {
  ...lg, type: 'logic-for', name: 'For', caption: 'For Loop', glyph: '⟳', size: 'square', source: true, delaying: true,
  keywords: 'for loop repeat count counting range iterate times each step from to increment foreach nested',
  inputs: LOOP_INPUTS(),
  outputs: LOOP_OUTPUTS(FOR_WHAT),
  params: forParams({}),
  dynamicParams: (p) => forParams(p),
  dynamicPorts: (p) => ({ outputs: nestedOutputs(p, FOR_WHAT) }),
  run(c) {
    const items = loopItems(c.params);
    const range: Record<string, { f: ReturnType<Ctx['dec']>; to: ReturnType<Ctx['dec']>; step: ReturnType<Ctx['dec']> }> = {};
    for (const level of ['', ...items.map((it) => it.path)]) {
      const r = { f: c.dec(lk('from', level)), to: c.dec(lk('to', level)), step: c.dec(lk('step', level)) };
      if (forValue(r.f, r.to, r.step, 0) === null) { c.view({ state: 'error' }); return c.fail('The step can’t be 0.'); }
      range[level] = r;
    }
    const { f, to, step } = range[''];
    loop(c, {
      kids: loopKids(items),
      decide: (path, iter) => {
        const g = range[path];
        const r = g && forValue(g.f, g.to, g.step, iter);
        return r && r.more ? { go: true, value: packDec(r.value) } : { go: false, why: 'done' };
      },
      limit: () => 0,
    }, { from: plain(packDec(f)), to: plain(packDec(to)), step: plain(packDec(step)), now: c.state.iter > 0 ? plain(packDec(forValue(f, to, step, c.state.iter - 1)!.value)) : '' });
  },
  doc: {
    summary: 'Counts from one value to another in steps, going round once for each, up or down.',
    runtime: 'The loop starts when the program starts (or with a signal on Start) and goes round once per Time per loop: every tick when that is 0. On every loop the Each loop output sends the counting value: Count from, then Count from + Step, and so on up to Count to, or down to it when Count to is below Count from. The numbers are exact decimals, so counting from 0 to 1 in steps of 0.1 gives exactly 0.1, 0.2, 0.3 … 1. Loop number counts the times round from 1, Running says whether it is still going, and Done sends the number of loops when it ends. Stop ends the loop at once. Because the loop goes round in simulation time, it never freezes the program, however long it is.',
    errors: ['A Step of 0 gives an error, because the count would never move.'],
    examples: ['From 1 to 5 in steps of 1: the values 1, 2, 3, 4, 5, and then Done with 5.', 'From 10 to 0 in steps of 2.5: counts down 10, 7.5, 5, 2.5, 0.'],
  },
};

export const logic: ModuleDef[] = [variables, ifElse, whileLoop, forLoop];
export type { ListStepper };
