import type { ModuleDef } from '../types';
import { toBool } from '../util';
import { inp, out } from './kit';

// The Logic Gates section: NOT, OR, NOR, XOR, XNOR, AND and NAND. Each one is a small chip built like the Adder: its inputs A and B
// are on the north edge and its single output is on the south edge. Inputs take booleans or numbers (0 is false, any other number is
// true, so 1 and 0 work as they do in a circuit), and the output is a boolean, which a number input reads back as 1 or 0.

interface Gate {
  type: string;
  name: string;
  glyph: string;
  /** How the gate reads on its face. */
  symbol: string;
  /** What B counts as when it isn't connected: the value that leaves the gate answering for A alone. */
  rest: boolean;
  unary?: boolean;
  f: (a: boolean, b: boolean) => boolean;
  keywords: string;
  summary: string;
  runtime: string;
}

const GATES: Gate[] = [
  { type: 'gate-not', name: 'NOT Gate', glyph: 'NOT', symbol: '¬A', rest: false, unary: true, f: (a) => !a, keywords: 'not inverter invert negate flip complement boolean logic gate',
    summary: 'Flips a true / false value: true becomes false, and false becomes true.', runtime: 'out = NOT A. A is true when it is true or any number other than 0. The output is true while A is false, and false while A is true.' },
  { type: 'gate-or', name: 'OR Gate', glyph: 'OR', symbol: 'A ∨ B', rest: false, f: (a, b) => a || b, keywords: 'or either any boolean logic gate disjunction',
    summary: 'True when at least one of its inputs is true.', runtime: 'out = A OR B. The output is false only when both A and B are false. A missing B counts as false, so the gate then passes A on.' },
  { type: 'gate-nor', name: 'NOR Gate', glyph: 'NOR', symbol: '¬(A ∨ B)', rest: false, f: (a, b) => !(a || b), keywords: 'nor neither none boolean logic gate',
    summary: 'True only when none of its inputs is true.', runtime: 'out = NOT (A OR B). The output is true only when both A and B are false. A missing B counts as false, so the gate then acts as NOT A.' },
  { type: 'gate-xor', name: 'XOR Gate', glyph: 'XOR', symbol: 'A ⊕ B', rest: false, f: (a, b) => a !== b, keywords: 'xor exclusive or different odd parity boolean logic gate',
    summary: 'True when exactly one of its two inputs is true.', runtime: 'out = A XOR B. The output is true when A and B differ, and false when they are the same. A missing B counts as false, so the gate then passes A on.' },
  { type: 'gate-xnor', name: 'XNOR Gate', glyph: 'XNOR', symbol: '¬(A ⊕ B)', rest: false, f: (a, b) => a === b, keywords: 'xnor equivalence same equal match boolean logic gate',
    summary: 'True when its two inputs are the same.', runtime: 'out = NOT (A XOR B). The output is true when A and B are both true or both false. A missing B counts as false, so the gate then acts as NOT A.' },
  { type: 'gate-and', name: 'AND Gate', glyph: 'AND', symbol: 'A ∧ B', rest: true, f: (a, b) => a && b, keywords: 'and both all boolean logic gate conjunction',
    summary: 'True only when both of its inputs are true.', runtime: 'out = A AND B. The output is true only when A and B are both true. A missing B counts as true, so the gate then passes A on.' },
  { type: 'gate-nand', name: 'NAND Gate', glyph: 'NAND', symbol: '¬(A ∧ B)', rest: true, f: (a, b) => !(a && b), keywords: 'nand not and universal boolean logic gate',
    summary: 'False only when both of its inputs are true.', runtime: 'out = NOT (A AND B). The output is false only when A and B are both true. A missing B counts as true, so the gate then acts as NOT A.' },
];

const A_DOC = 'First input. A boolean, or a number: 0 is false and any other number is true.';
const B_DOC = 'Second input, in the same way. When nothing is connected to it, it counts as the value that leaves the gate answering for A alone.';
const OUT_DOC = 'The result of the gate, as a boolean. Into a number input it arrives as 1 (true) or 0 (false).';

const make = (g: Gate): ModuleDef => ({
  category: 'Logic Gates', family: 'gate', size: 'chip', type: g.type, name: g.name, caption: g.name, glyph: g.glyph,
  chip: () => g.symbol, keywords: g.keywords,
  inputs: g.unary ? [inp('a', 'A', 'bool', A_DOC)] : [inp('a', 'A', 'bool', A_DOC), inp('b', 'B', 'bool', B_DOC, 'top', true)],
  outputs: [out('out', 'Output', 'bool', OUT_DOC)],
  params: [],
  run(c) {
    const a = toBool(c.get('a'));
    const b = g.unary ? g.rest : c.has('b') ? toBool(c.get('b')) : g.rest;
    c.emit('out', g.f(a, b));
  },
  doc: { summary: g.summary, runtime: g.runtime },
});

export const gates: ModuleDef[] = GATES.map(make);
