import type { Ctx, ListStepper, ModuleDef, ParamDef, Params, PortDef } from '../types';
import { tr } from '../../i18n';
import { bol, dnum, inp, num, out, sel, txt } from './kit';
import { toBool } from '../util';
import { packDec } from '../decimal';
import {
  RELATIONS, VAR_TYPES, coerceVar, countOf, forValue, plain, readOperand, shortText, testRelation,
} from '../logic';

// The Logic section: Variables, If / Else, While and For.
//
// Like the Calculus Engine, every list in here is open-ended. A Variables module holds as many variables as you like, an If / Else as many
// branches, a While as many conditions. The number of each is itself a setting, changed with the + and − buttons on the module (or in the
// inspector), and it has no upper limit. Each row has its own pins: a variable has a pin to set it and a pin of its own to read it, a
// branch or condition has pins for the two values it compares, and every other setting has a setting pin as usual.

const lg = { category: 'Logic' as const, family: 'logic' as const };

const sideOf = (i: number): 'bottom' | 'right' => (i === 0 ? 'bottom' : 'right');
const text = (p: Params, key: string, def: string) => { const v = p[key]; return typeof v === 'string' ? v : def; };

// ───────────────────────────── Variables ─────────────────────────────

export const varCount = (p: Params) => countOf(p.vc, 1, 1);
export const defaultVarName = (k: number) => `var${k}`;
export const variableName = (p: Params, k: number) => {
  const name = text(p, `vn${k}`, defaultVarName(k)).trim();
  return !name || name === defaultVarName(k) ? tr('Variable {n}', { n: k }) : name;
};
const varName = variableName;

function variableParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [
    { ...num('vc', 'Variables', 1, 1, Infinity, 1, 'How many variables the module holds: any number, 1 or more. Each one gets its own pins. Use the + and − buttons on the module or type a number here. Removing a variable removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (let k = 1; k <= varCount(p); k++) {
    list.push(txt(`vn${k}`, `Name of variable ${k}`, defaultVarName(k), 'The name of the variable. It labels the variable’s pins and its row on the module. It’s only a name, so two variables may even share one.', { maxLength: 60 }));
    list.push({ ...sel(`vt${k}`, `Type of variable ${k}`, 'auto', VAR_TYPES, 'What the variable holds. Automatic reads what is typed (5 is a number, true is a boolean, anything else is text) and keeps the type of every signal that arrives. The other types turn everything that arrives into that type.'), pin: false });
    list.push(txt(`vv${k}`, `Starting value of variable ${k}`, '0', 'The value the variable has when the program starts and after a reset. Changing it, here or with a signal on its pin, sets the variable to the new value.', { maxLength: 2000 }));
  }
  return list;
}

function variablePorts(p: Params): { inputs: PortDef[]; outputs: PortDef[] } {
  const inputs: PortDef[] = [], outputs: PortDef[] = [];
  for (let k = 1; k <= varCount(p); k++) {
    const name = varName(p, k);
    inputs.push(inp(`set${k}`, tr('Set {name}', { name }), 'any', tr('Every value that arrives is stored in this variable (turned into its type first). The variable keeps it until something else is set.'), 'top', true));
    outputs.push(out(`v${k}`, name, 'any', tr('The value of this variable. It’s sent when the program starts and every time the variable changes.'), sideOf(k - 1)));
  }
  return { inputs, outputs };
}

const variables: ModuleDef = {
  ...lg, type: 'logic-variables', name: 'Variables', caption: 'Variables', glyph: 'x=', size: 'square', source: true, delaying: true,
  keywords: 'variable variables set get store assign value memory name let var state data hold remember',
  inputs: [inp('reset', 'Reset', 'any', 'Each arriving true value puts every variable back to its starting value.', 'left', true)],
  outputs: [out('all', 'All variables', 'data', 'The values of all the variables, as a list in the same order as the variables.', 'right')],
  params: variableParams({}),
  dynamicParams: (p) => variableParams(p),
  dynamicPorts: variablePorts,
  steppers: [{ key: 'vc', glyph: 'x', label: 'Variables', less: 'Remove the last variable and its pins', more: 'Add a variable with pins of its own', min: 1 }],
  run(c) {
    const s = c.state, n = varCount(c.params);
    s.vals ??= {}; s.init ??= {};
    const types: string[] = [];
    for (let k = 1; k <= n; k++) {
      const type = c.str(`vt${k}`), start = c.str(`vv${k}`), key = `${type}\u0000${start}`;
      types[k] = type;
      if (s.init[k] !== key) {
        s.init[k] = key;
        s.vals[k] = startValue(c, k, type, start);
      }
    }
    if (c.has('reset') && c.changed('reset') && toBool(c.get('reset'))) for (let k = 1; k <= n; k++) s.vals[k] = startValue(c, k, types[k], c.str(`vv${k}`));
    const hit: Record<number, boolean> = {};
    for (let k = 1; k <= n; k++) {
      if (!c.has(`set${k}`) || !c.changed(`set${k}`)) continue;
      const v = coerceVar(c.get(`set${k}`), types[k]);
      if (v === undefined) { c.warn(`Variable “${varName(c.params, k)}” can’t hold that value as a ${types[k] === 'number' ? 'number' : 'type'}, so it keeps its value.`); continue; }
      s.vals[k] = v; hit[k] = true;
    }
    const rows: { name: string; text: string; kind: string }[] = [];
    const all: unknown[] = [];
    for (let k = 1; k <= n; k++) {
      const v = s.vals[k];
      c.emit(`v${k}`, v, c.strength, !!hit[k]);
      all.push(v);
      if (rows.length < 8) rows.push({ name: varName(c.params, k), text: shortText(v, 12), kind: typeof v === 'boolean' ? 'bool' : typeof v === 'string' ? 'text' : Array.isArray(v) ? 'list' : 'num' });
    }
    c.emit('all', all);
    c.view({ rows, count: n });
  },
  doc: {
    summary: 'Holds any number of named variables: values you can set, read and reset while the program runs.',
    runtime: 'Each variable has a name, a type and a starting value, and its own pins: Set (every value that arrives is stored) and an output that carries its value. Hover over or select the module and use the + and − buttons to add or remove a variable. There is no limit to how many it holds. The variable keeps its value until something sets it again, so a variable is how a program remembers. Wire a variable through an Adder and back into its own Set pin to count, or use it with a While loop to keep a running total. Reset puts every variable back to its starting value, and the All variables output lists them all. Automatic type reads what is typed (5 is a number, true is a boolean) and keeps the type of whatever arrives. A Number, Text or True / false variable turns everything that arrives into that type. The module counts as state, so feedback loops through it are allowed.',
    errors: ['A Number variable that receives something that isn’t a number keeps its value and shows a warning.'],
    examples: ['A variable named score with the starting value 0: wire a Counter’s output into its Set pin and every point you score is remembered.', 'Two variables, x and y: a While loop sets x to x + 1 until x reaches 10.'],
  },
};

function startValue(c: Ctx, k: number, type: string, start: string): unknown {
  const v = coerceVar(start, type);
  if (v !== undefined) return v;
  c.warn(`The starting value of variable “${varName(c.params, k)}” isn’t a number, so it starts at 0.`);
  return 0;
}

// ───────────────────────────── conditions, shared by If / Else and While ─────────────────────────────

const REL_DOC = 'How the left and the right value are compared. Numbers are compared digit for digit, true and false as booleans, and anything else as text. The last three look only at the left value.';

/** One row of tests: the left and right fallback texts, the relation. `pre` is the key prefix (b for branches, c for conditions). */
function testParams(pre: string, k: number, what: string): ParamDef[] {
  return [
    { ...txt(`${pre}a${k}`, `${what} ${k}: left value`, '', 'The left value, used when nothing is connected to its pin. Type a number, text, true or false.', { maxLength: 400, placeholder: 'x' }), pin: false },
    sel(`${pre}o${k}`, `${what} ${k}: relation`, 'gt', RELATIONS, REL_DOC),
    { ...txt(`${pre}b${k}`, `${what} ${k}: right value`, '0', 'The right value, used when nothing is connected to its pin. Type a number, text, true or false.', { maxLength: 400, placeholder: '0' }), pin: false },
  ];
}

function operandPins(pre: string, k: number, name: string): PortDef[] {
  return [
    inp(`${pre}a${k}`, tr('{name} · left', { name }), 'any', tr('The left value of this test. While nothing is connected, the typed left value is used.'), 'left', true),
    inp(`${pre}b${k}`, tr('{name} · right', { name }), 'any', tr('The right value of this test. While nothing is connected, the typed right value is used.'), 'left', true),
  ];
}

/** The two values of a test: the signal on its pin, or else the typed text. */
function operands(c: Ctx, pre: string, k: number): { a: unknown; b: unknown; op: string; aPin: boolean; bPin: boolean } {
  const aPin = c.has(`${pre}a${k}`), bPin = c.has(`${pre}b${k}`);
  const a = aPin ? c.get(`${pre}a${k}`) : (c.str(`${pre}a${k}`) === '' ? undefined : readOperand(c.str(`${pre}a${k}`)));
  const b = bPin ? c.get(`${pre}b${k}`) : readOperand(c.str(`${pre}b${k}`));
  return { a, b, op: c.str(`${pre}o${k}`), aPin, bPin };
}

/** The pieces of a test shown on the face; the relation is translated at render time when the language changes. */
function testParts(o: { a: unknown; b: unknown; op: string }, left: string, right: string): { left: string; op: string; right: string } {
  return {
    left: o.a === undefined ? left || '…' : shortText(o.a, 9),
    op: o.op,
    right: o.b === undefined ? right || '…' : shortText(o.b, 9),
  };
}

// ───────────────────────────── If / Else ─────────────────────────────

export const branchCount = (p: Params) => countOf(p.bn, 1, 1);
const branchName = (p: Params, k: number) => {
  const own = text(p, `bl${k}`, '').trim();
  if (own) return own;
  return k === 1 ? tr('If') : p.mode === 'all' ? tr('If {n}', { n: k }) : tr('Else if {n}', { n: k });
};

function ifParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [
    sel('mode', 'When several are true', 'first', [['first', 'First one only (else if)'], ['all', 'Every one (separate ifs)']], 'First one only works like if … else if … else: the branches are tried in order and the first whose test holds gets the value. Every one lets every branch whose test holds get it.'),
    { ...num('bn', 'Branches', 1, 1, Infinity, 1, 'How many branches (if, else if, else if …) the module holds: any number, 1 or more. Each one gets its own test, its own pins and its own output. Use the + and − buttons on the module or type a number here. Removing a branch removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (let k = 1; k <= branchCount(p); k++) {
    list.push({ ...txt(`bl${k}`, `Name of branch ${k}`, '', 'What the branch is called on the module and its pins. Leave it empty for If, Else if 2, Else if 3 and so on.', { maxLength: 40, placeholder: k === 1 ? 'If' : 'Else if' }), pin: false });
    list.push(...testParams('b', k, 'Branch'));
  }
  list.push(bol('else', 'Else branch', true, 'Adds an Else output. It gets the value when none of the branches has a test that holds.'));
  return list;
}

function ifPorts(p: Params): { inputs: PortDef[]; outputs: PortDef[] } {
  const inputs: PortDef[] = [], outputs: PortDef[] = [];
  const n = branchCount(p);
  for (let k = 1; k <= n; k++) {
    const name = branchName(p, k);
    inputs.push(...operandPins('b', k, name));
    outputs.push(out(`o${k}`, name, 'any', tr('Gets the value while this branch’s test holds (and no earlier branch took it, unless every branch may). It’s empty otherwise.'), sideOf(k - 1)));
  }
  if (p.else !== false) outputs.push(out('else', tr('Else'), 'any', tr('Gets the value while none of the branches has a test that holds. It’s empty otherwise.'), 'right'));
  outputs.push(out('index', tr('Branch number'), 'num', tr('Which branch took the value: 1 for the first, 2 for the second and so on, or 0 when it went to Else or nowhere.'), 'right'));
  outputs.push(out('matched', tr('Matched'), 'bool', tr('True while at least one branch has a test that holds.'), 'right'));
  return { inputs, outputs };
}

const ifElse: ModuleDef = {
  ...lg, type: 'logic-if', name: 'If / Else', caption: 'If / Else', glyph: '?', size: 'square',
  keywords: 'if else elseif conditional condition branch decision choose switch case test when then otherwise compare',
  inputs: [inp('in', 'Value', 'any', 'The value to send to the branch that wins. If nothing is connected, the winning branch sends its left value (Else sends the first branch’s left value), or true if there is none.', 'top', true)],
  outputs: [],
  params: ifParams({}),
  dynamicParams: (p) => ifParams(p),
  dynamicPorts: ifPorts,
  steppers: [{ key: 'bn', glyph: '?', label: 'Branches', less: 'Remove the last branch and its pins', more: 'Add a branch with pins of its own', min: 1 }],
  run(c) {
    const p = c.params, n = branchCount(p), all = p.mode === 'all';
    const rows: { name: string; left: string; op: string; right: string; hit: boolean }[] = [];
    const hits: number[] = [];
    const lefts: unknown[] = [];
    for (let k = 1; k <= n; k++) {
      const o = operands(c, 'b', k);
      let ok = false;
      try { ok = testRelation(o.a, o.b, o.op); } catch { ok = false; }
      lefts[k] = o.a;
      if (ok && (all || hits.length === 0)) hits.push(k);
      if (rows.length < 8) rows.push({ name: branchName(p, k), ...testParts(o, c.str(`ba${k}`), c.str(`bb${k}`)), hit: ok });
    }
    const send = (k: number) => { const v = c.has('in') ? c.get('in') : lefts[k || 1]; return v !== undefined && v !== '' ? v : true; };
    const ev = c.changed('in');
    for (let k = 1; k <= n; k++) c.emit(`o${k}`, hits.includes(k) ? send(k) : undefined, c.strength, ev);
    const none = hits.length === 0;
    if (p.else !== false) c.emit('else', none ? send(0) : undefined, c.strength, ev);
    c.emit('index', hits.length ? hits[0] : 0);
    c.emit('matched', !none);
    c.view({ rows: rows.map((r, i) => ({ ...r, hit: hits.includes(i + 1) })), count: n, none, else: p.else !== false });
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

type LoopStep = { go: true; value: unknown } | { go: false; why: 'done' | 'limit' };

/** The loop machine shared by While and For: Start begins it, Stop ends it, and every `pace` it asks `decide` for the next loop. */
function loop(c: Ctx, decide: (iter: number) => LoopStep, extraView: Record<string, unknown>, limit = 0) {
  const s = c.state;
  s.iter ??= 0; s.running ??= false; s.mode ??= STATE; s.next ??= 0;
  const start = c.has('start') && c.changed('start') && toBool(c.get('start'));
  const stop = c.has('stop') && c.changed('stop') && toBool(c.get('stop'));
  let began = false;
  if (!s.booted) { s.booted = true; if (c.bool('auto')) began = true; }
  const finish = (why: string) => {
    s.running = false; s.mode = why;
    c.emit('body', undefined);
    c.emit('done', s.iter, c.strength, true);
  };
  if (stop && s.running) finish('stopped');
  else if (start || began) { s.running = true; s.iter = 0; s.next = c.time; s.mode = 'running'; began = true; }
  if (s.running && c.time >= s.next - 1e-6) {
    const step = decide(s.iter);
    if (!step.go) finish(step.why);
    else if (limit > 0 && s.iter >= limit) finish('limit');
    else {
      s.iter++;
      c.emit('body', step.value, c.strength, true);
      const ms = Math.max(c.num('pace'), c.tickMs);
      s.next = c.time + ms;
      c.wake(ms);
    }
  }
  c.emit('index', s.iter);
  c.emit('running', s.running);
  c.view({ state: s.mode, iter: s.iter, ...extraView });
}

// ───────────────────────────── While ─────────────────────────────

export const condCount = (p: Params) => countOf(p.cn, 1, 1);
const condName = (k: number) => tr('Condition {n}', { n: k });

function whileParams(p: Params): ParamDef[] {
  const list: ParamDef[] = [
    sel('kind', 'Loop', 'while', [['while', 'Repeat while true'], ['until', 'Repeat until true']], 'While keeps going round as long as the conditions hold and stops when they stop holding. Until does the opposite: it keeps going round until the conditions hold.'),
    sel('join', 'Conditions must be', 'all', [['all', 'All true'], ['any', 'At least one true'], ['none', 'None true']], 'How the conditions are put together into one answer: every one has to hold, at least one has to hold, or none of them may hold.'),
    { ...num('cn', 'Conditions', 1, 1, Infinity, 1, 'How many conditions the loop checks: any number, 1 or more. Each one gets its own pins. Use the + and − buttons on the module or type a number here. Removing a condition removes its pins and its settings.'), pin: false, hideRange: true },
  ];
  for (let k = 1; k <= condCount(p); k++) list.push(...testParams('c', k, 'Condition'));
  list.push(bol('once', 'Always go round once', false, 'Go round at least one time even if the conditions say to stop straight away, like do … while.'));
  list.push(...LOOP_SETTINGS());
  list.push({ ...num('limit', 'Most loops', 0, 0, Infinity, 1, 'A safety stop that you can choose: the loop ends after this many times round. 0 means no limit at all.'), hideRange: true });
  return list;
}

function whilePorts(p: Params): { inputs: PortDef[] } {
  const inputs: PortDef[] = [];
  for (let k = 1; k <= condCount(p); k++) inputs.push(...operandPins('c', k, condName(k)));
  return { inputs };
}

const whileLoop: ModuleDef = {
  ...lg, type: 'logic-while', name: 'While', caption: 'While Loop', glyph: '↻', size: 'square', source: true, delaying: true,
  keywords: 'while until loop repeat iterate do cycle again condition keep going break continue',
  inputs: LOOP_INPUTS(),
  outputs: LOOP_OUTPUTS('Sent on every loop, with the loop number. Wire it to whatever should happen each time round.'),
  params: whileParams({}),
  dynamicParams: (p) => whileParams(p),
  dynamicPorts: whilePorts,
  steppers: [{ key: 'cn', glyph: '?', label: 'Conditions', less: 'Remove the last condition and its pins', more: 'Add a condition with pins of its own', min: 1 }],
  run(c) {
    const n = condCount(c.params), join = c.str('join'), until = c.str('kind') === 'until';
    const rows: { left: string; op: string; right: string; hit: boolean }[] = [];
    let holds = 0;
    for (let k = 1; k <= n; k++) {
      const o = operands(c, 'c', k);
      let ok = false;
      try { ok = testRelation(o.a, o.b, o.op); } catch { ok = false; }
      if (ok) holds++;
      if (rows.length < 6) rows.push({ ...testParts(o, c.str(`ca${k}`), c.str(`cb${k}`)), hit: ok });
    }
    const cond = join === 'any' ? holds > 0 : join === 'none' ? holds === 0 : holds === n;
    const keep = until ? !cond : cond;
    loop(c, (iter) => (keep || (iter === 0 && c.bool('once')) ? { go: true, value: iter + 1 } : { go: false, why: 'done' }), { rows, count: n, cond, until }, c.num('limit'));
  },
  doc: {
    summary: 'Repeats while its conditions hold, as many conditions as you like. Until, break and do … while are settings.',
    runtime: 'Each condition compares a left value with a right value, each from its pin or from the text typed in the inspector, and the conditions are put together as All true, At least one true or None true. The loop starts when the program starts (or with a signal on Start, which also starts it again) and goes round once per Time per loop: every tick when that is 0. On every loop the Each loop output sends the loop number. Before each loop the conditions are checked again with the values they have at that moment, so something in the loop (a variable that is set, a counter that counts) can change the answer. When they stop holding, the loop ends and Done sends the number of loops. Until turns the test round, Always go round once makes it a do … while, and Stop ends the loop at once. Most loops is an optional safety stop (0 means none). Because the loop goes round in simulation time, it never freezes the program, and a loop that never ends simply keeps running until you press Stop. Hover over or select the module and use the + and − buttons to add or remove a condition. There is no limit to how many it holds.',
    errors: ['A loop whose conditions always hold never ends by itself. Use Stop, or set Most loops.', 'Values travel back to the conditions through the wires, so when the loop body feeds them through several modules in a ring, give each loop enough Time per loop for the change to arrive.'],
    examples: ['A variable x starts at 0. While x < 5, each loop adds 1 to x through an Adder wired back into the variable: five loops, then Done.', 'Two conditions with All true: keep going while the battery is above 10 and the door is closed.'],
  },
};

// ───────────────────────────── For ─────────────────────────────

const forLoop: ModuleDef = {
  ...lg, type: 'logic-for', name: 'For', caption: 'For Loop', glyph: '⟳', size: 'square', source: true, delaying: true,
  keywords: 'for loop repeat count counting range iterate times each step from to increment foreach',
  inputs: LOOP_INPUTS(),
  outputs: LOOP_OUTPUTS('Sent on every loop, with the counting value: the value it starts at, then one step further, then two steps further and so on.'),
  params: [
    dnum('from', 'Count from', 1, -1e9, 1e9, 1, 'The value the count starts at.'),
    dnum('to', 'Count to', 10, -1e9, 1e9, 1, 'The value the count stops at. It’s included when the steps land on it. If it is below Count from, the loop counts down.'),
    dnum('step', 'Step', 1, 0, 1e9, 1, 'How much the count moves each time. It’s a size, not a direction: the loop goes up or down depending on Count from and Count to. It can’t be 0.'),
    ...LOOP_SETTINGS(),
  ],
  run(c) {
    const f = c.dec('from'), to = c.dec('to'), step = c.dec('step');
    if (forValue(f, to, step, 0) === null) { c.view({ state: 'error' }); return c.fail('The step can’t be 0.'); }
    loop(c, (iter) => {
      const r = forValue(f, to, step, iter);
      return r && r.more ? { go: true, value: packDec(r.value) } : { go: false, why: 'done' };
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
