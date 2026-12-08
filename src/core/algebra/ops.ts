// The operations of the Algebra Engine: one table (id, category, label, the settings each one reads) and one runner. The module and its
// setting pins are generated from this table, so an operation exists in the interface only when it exists here.

import * as R from './rational';
import { AlgebraError, type Q } from './rational';
import * as X from './expr';
import type { Expr } from './expr';
import * as P from './poly';
import * as S from './solve';
import * as T from './trig';
import { approxC } from './numeric';
import { displayOrder, show } from './print';
import { unknownsOf } from './vars';

export type Category = 'evaluate' | 'solve' | 'manip' | 'poly' | 'complex' | 'trig' | 'number' | 'convert';
/** The settings an operation reads (everything else is hidden, with no setting pin, while it is selected). */
export type Need = 'var' | 'vars' | 'expr2' | 'mode' | 'domain' | 'field' | 'angle' | 'digits' | 'range' | 'constraints' | 'ics' | 'dep' | 'part' | 'places';
export interface OpDef { id: string; cat: Category; label: string; doc: string; needs: Need[]; system?: boolean }

export const CATEGORIES: [Category, string][] = [
  ['evaluate', 'Evaluate and simplify'], ['solve', 'Equations and inequalities'], ['manip', 'Expression manipulation'], ['poly', 'Polynomial tools'],
  ['complex', 'Complex numbers'], ['trig', 'Trigonometry'], ['number', 'Number tools'], ['convert', 'Conversions'],
];
export const OPS: OpDef[] = [
  { id: 'simplify', cat: 'evaluate', label: 'Evaluate', doc: 'Fills in the connected variables and simplifies exactly: 3/4 + x with x = 5 gives 23/4.', needs: ['angle'] },
  { id: 'solve', cat: 'solve', label: 'Solve', doc: 'Solves an equation or inequality for the variable, exactly.', needs: ['var', 'domain', 'mode', 'digits', 'range', 'angle'] },
  { id: 'zeros', cat: 'solve', label: 'Zeros', doc: 'The values of the variable that make the expression zero.', needs: ['var', 'domain', 'mode', 'digits', 'range', 'angle'] },
  { id: 'nsolve', cat: 'solve', label: 'Numerical solve', doc: 'Real roots as decimals with the chosen precision, searched in the interval.', needs: ['var', 'digits', 'range', 'angle'] },
  { id: 'csolve', cat: 'solve', label: 'Complex solve', doc: 'Solves over the complex numbers.', needs: ['var', 'mode', 'digits', 'angle'] },
  { id: 'czeros', cat: 'solve', label: 'Complex zeros', doc: 'The complex values that make the expression zero.', needs: ['var', 'mode', 'digits', 'angle'] },
  { id: 'system', cat: 'solve', label: 'Solve system of equations', doc: 'Every line is one equation; solves them together for the unknowns.', needs: ['vars', 'domain', 'mode', 'digits'], system: true },
  { id: 'linsys', cat: 'solve', label: 'Solve linear system', doc: 'Linear equations, one per line, solved exactly by elimination.', needs: ['vars'], system: true },
  { id: 'domsolve', cat: 'solve', label: 'Solve with constraints', doc: 'Solves and keeps only the solutions that meet the constraints.', needs: ['var', 'domain', 'mode', 'digits', 'range', 'constraints', 'angle'] },
  { id: 'ode', cat: 'solve', label: 'Solve differential equation', doc: 'Linear differential equations with constant coefficients, with optional initial conditions.', needs: ['var', 'dep', 'ics'] },
  { id: 'expand', cat: 'manip', label: 'Expand', doc: 'Multiplies out products and powers.', needs: [] },
  { id: 'factor', cat: 'manip', label: 'Factor', doc: 'Factors polynomials over the rationals (or the reals or complex numbers) and takes out common factors.', needs: ['var', 'field'] },
  { id: 'together', cat: 'manip', label: 'Common denominator', doc: 'Writes the expression as one fraction.', needs: [] },
  { id: 'propfrac', cat: 'manip', label: 'Proper fraction', doc: 'A whole part plus a proper fraction: 23/4 = 5 + 3/4; for fractions of polynomials, quotient + remainder/divisor.', needs: ['var'] },
  { id: 'numer', cat: 'manip', label: 'Numerator', doc: 'The numerator after writing the expression as one fraction.', needs: [] },
  { id: 'denom', cat: 'manip', label: 'Denominator', doc: 'The denominator after writing the expression as one fraction.', needs: [] },
  { id: 'extract', cat: 'manip', label: 'Extract part', doc: 'The terms, the factors, the numerator or the denominator.', needs: ['part'] },
  { id: 'pquo', cat: 'poly', label: 'Quotient of polynomials', doc: 'Q(x) with P(x) = Q(x)·D(x) + R(x).', needs: ['var', 'expr2'] },
  { id: 'prem', cat: 'poly', label: 'Remainder of polynomials', doc: 'R(x) with P(x) = Q(x)·D(x) + R(x), deg R < deg D.', needs: ['var', 'expr2'] },
  { id: 'proots', cat: 'poly', label: 'Roots of polynomial', doc: 'Every root, repeated as often as its multiplicity.', needs: ['var', 'domain', 'mode', 'digits'] },
  { id: 'pcoeffs', cat: 'poly', label: 'Coefficients of polynomial', doc: 'The coefficients from the highest power down to the constant term.', needs: ['var'] },
  { id: 'pdeg', cat: 'poly', label: 'Degree of polynomial', doc: 'The highest power with a nonzero coefficient (−∞ for the zero polynomial).', needs: ['var'] },
  { id: 'pgcd', cat: 'poly', label: 'Polynomial GCD', doc: 'The greatest common divisor, with whole coprime coefficients and a positive leading coefficient.', needs: ['var', 'expr2'] },
  { id: 'plcm', cat: 'poly', label: 'Polynomial LCM', doc: 'The least common multiple, normalised like the GCD.', needs: ['var', 'expr2'] },
  { id: 'partfrac', cat: 'poly', label: 'Partial fraction expansion', doc: 'A fraction of polynomials as a polynomial plus simple fractions.', needs: ['var'] },
  { id: 'cre', cat: 'complex', label: 'Real part', doc: 'The real part (variables are taken to be real).', needs: [] },
  { id: 'cim', cat: 'complex', label: 'Imaginary part', doc: 'The imaginary part (variables are taken to be real).', needs: [] },
  { id: 'cconj', cat: 'complex', label: 'Complex conjugate', doc: 'a + bi becomes a − bi.', needs: [] },
  { id: 'carg', cat: 'complex', label: 'Argument', doc: 'The principal angle in (−π, π], in the chosen angle unit.', needs: ['angle'] },
  { id: 'cabs', cat: 'complex', label: 'Magnitude', doc: 'The absolute value √(a² + b²).', needs: [] },
  { id: 'texpand', cat: 'trig', label: 'Trigonometric expand', doc: 'Sums and multiple angles written in single angles: sin(2x) = 2 sin x cos x.', needs: ['angle'] },
  { id: 'tcollect', cat: 'trig', label: 'Trigonometric collect', doc: 'Products and powers of sines and cosines combined into single terms: 2 sin x cos x = sin(2x).', needs: ['angle'] },
  { id: 'tosincos', cat: 'trig', label: 'Convert to sin and cos', doc: 'tan, sec, csc and cot written with sin and cos.', needs: ['angle'] },
  { id: 'tosin', cat: 'trig', label: 'Convert to sin', doc: 'Even powers of cos replaced with 1 − sin².', needs: ['angle'] },
  { id: 'tocos', cat: 'trig', label: 'Convert to cos', doc: 'Even powers of sin replaced with 1 − cos².', needs: ['angle'] },
  { id: 'totan', cat: 'trig', label: 'Convert to tan', doc: 'sin and cos combined into tan where their powers allow it (where cos ≠ 0).', needs: ['angle'] },
  { id: 'gcd', cat: 'number', label: 'GCD', doc: 'The greatest common divisor of two whole numbers (or fractions).', needs: ['expr2'] },
  { id: 'lcm', cat: 'number', label: 'LCM', doc: 'The least common multiple of two whole numbers (or fractions).', needs: ['expr2'] },
  { id: 'remainder', cat: 'number', label: 'Remainder', doc: 'a − b·trunc(a/b): the remainder has the sign of a.', needs: ['expr2'] },
  { id: 'factorial', cat: 'number', label: 'Factorial', doc: 'n! for a whole number n from 0 to 5000.', needs: [] },
  { id: 'isprime', cat: 'number', label: 'Is prime', doc: 'Whether a whole number is prime.', needs: [] },
  { id: 'iseven', cat: 'number', label: 'Is even', doc: 'Whether a whole number is even (n mod 2 = 0). A fraction, a decimal or a complex number is not a whole number and is refused; an expression with a variable that has no value is left unresolved, never guessed.', needs: [] },
  { id: 'isodd', cat: 'number', label: 'Is odd', doc: 'Whether a whole number is odd (n mod 2 ≠ 0). Negative numbers work: −3 is odd. A value that is not a whole number is refused; an unresolved variable leaves the answer unresolved.', needs: [] },
  { id: 'square', cat: 'number', label: 'Square', doc: 'The square x² of a number or an expression, exactly: 3/4 gives 9/16, −3 gives 9, x stays x².', needs: [] },
  { id: 'cube', cat: 'number', label: 'Cube', doc: 'The cube x³ of a number or an expression, exactly: 2/3 gives 8/27, −3 gives −27, x stays x³.', needs: [] },
  { id: 'round', cat: 'number', label: 'Round', doc: 'Rounded to the number of decimal places (halves away from zero).', needs: ['places'] },
  { id: 'floor', cat: 'number', label: 'Floor', doc: 'The largest whole number not above the value.', needs: [] },
  { id: 'ceil', cat: 'number', label: 'Ceiling', doc: 'The smallest whole number not below the value.', needs: [] },
  { id: 'approx', cat: 'convert', label: 'Convert to decimal', doc: 'A decimal approximation with the chosen number of significant digits.', needs: ['digits', 'angle'] },
  { id: 'todeg', cat: 'convert', label: 'Convert to degrees', doc: 'An angle in radians, in degrees (exactly: π/6 → 30).', needs: [] },
  { id: 'torad', cat: 'convert', label: 'Convert to radians', doc: 'An angle in degrees, in radians (exactly: 30 → π/6).', needs: [] },
];
export const OP_BY_ID = new Map(OPS.map((o) => [o.id, o]));
export const opsOf = (cat: Category): OpDef[] => OPS.filter((o) => o.cat === cat);

export interface OpInput {
  exprs: Expr[];
  expr2: Expr | null;
  vars: string[];
  mode: 'exact' | 'numeric';
  domain: 'real' | 'complex';
  field: 'rational' | 'real' | 'complex';
  angle: 'rad' | 'deg';
  digits: number;
  lo?: Q; hi?: Q;
  constraints: Expr[];
  ics: Expr[];
  dep: string;
  part: 'terms' | 'factors' | 'numerator' | 'denominator';
  places: number;
  /** Values of connected variables. The unknowns an operation works on (solve for x, the polynomial variable) are never replaced. */
  bind: Map<string, Expr>;
}
/** One line of the result. An approximate line is written as decimals with `digits` significant digits. */
export interface Line { e: Expr; approx?: number }
/** `bool`: a true/false answer (Is prime, Is even, Is odd). `unresolved`: the question is fine but a variable has no value, so there is no answer yet (the line is “?”). */
export interface OpResult { lines: Line[]; notes: string[]; value?: Line; bool?: boolean; unresolved?: boolean; exact: boolean }

/** The variable an operation works on: the setting, or x, or the only variable there is. */
function pickVar(input: OpInput, e: Expr): string {
  if (input.vars[0]) return input.vars[0];
  const fs = [...X.freeSyms(e)].filter((n) => !n.startsWith('__'));
  if (fs.includes('x')) return 'x';
  if (fs.length === 1) return fs[0]!;
  if (fs.length === 0) return 'x';
  throw new AlgebraError('Name the variable (the Variable setting): the expression has more than one.', 'invalid');
}
/** The variables an expression still has, as a list for a message: x, y. */
export const symbolList = (e: Expr): string => [...X.freeSyms(e)].filter((n) => !n.startsWith('__')).join(', ');
/** Says that a variable without a value is the problem (not the expression): give it a value on its setting pin, in the inspector or from a Variables node. */
const unresolved = (what: string, s: Expr): AlgebraError => {
  const names = symbolList(s);
  return new AlgebraError(`${what} has to be a number, but ${names} ${names.includes(',') ? 'have' : 'has'} no value yet. Give ${names.includes(',') ? 'them' : 'it'} a value on the setting pin, in the inspector or with a Variables node.`, 'unresolved');
};
const qOf = (e: Expr, what: string): Q => {
  const s = X.simplify(e);
  if (s.k !== 'num') throw X.freeSyms(s).size ? unresolved(what, s) : new AlgebraError(`${what} has to be a number.`, 'invalid');
  return s.q;
};
const intOf = (e: Expr, what: string): bigint => { const v = qOf(e, what); if (!R.isInt(v)) throw new AlgebraError(`${what} has to be a whole number.`, 'invalid'); return v.n; };
const needP = (e: Expr, x: string): P.P => {
  const p = P.toP(X.simplify(e), x);
  if (!p) throw new AlgebraError(`This needs a polynomial in ${x} with numerical coefficients.`, 'invalid');
  return p;
};
/** Whole coprime coefficients with a positive leading one: the normal form of a gcd or lcm. */
const normalP = (p: P.P, x: string): Expr => (p.length ? P.fromP(P.primitive(p).prim.map((v) => R.q(v)), x) : X.ZERO);

// ---- factor, fractions ----------------------------------------------------------------------------------------------------------
function factorPart(p: Expr, hint: string | undefined, field: OpInput['field'], notes: string[]): Expr {
  const syms = [...X.freeSyms(p)];
  const v = hint && syms.includes(hint) ? hint : syms.length === 1 ? syms[0] : undefined;
  if (v && syms.length === 1) {
    const qp = P.toP(p, v);
    if (qp && P.deg(qp) >= 1) {
      const fz = P.factorQ(qp);
      if (!fz.complete) notes.push('The factor search reached its limit: some factors may not be split.');
      const parts: Expr[] = [X.num(fz.content)];
      for (const { f, m } of fz.factors) {
        if (P.deg(f) === 2 && field !== 'rational') {
          const disc = R.sub(R.mul(f[1]!, f[1]!), R.mul(R.qi(4), R.mul(f[2]!, f[0]!)));
          if (disc.n > 0n || field === 'complex') {
            const a = X.num(f[2]!), b = X.num(f[1]!);
            const r = X.sqrt(X.num(disc));
            const r1 = X.div(X.sub(X.neg(b), r), X.mul(X.TWO, a)), r2 = X.div(X.add(X.neg(b), r), X.mul(X.TWO, a));
            parts.push(X.pow(a, X.int(m)), X.pow(X.sub(X.sym(v), r1), X.int(m)), X.pow(X.sub(X.sym(v), r2), X.int(m)));
            continue;
          }
        }
        if (P.deg(f) >= 3 && field !== 'rational') notes.push('Factors of degree 3 or more are split over the rationals only.');
        parts.push(X.pow(P.fromP(f, v), X.int(m)));
      }
      return X.simpMul(parts);
    }
  }
  // several variables (or not a polynomial): the common numerical factor and the common power of each variable
  const ex = X.expand(p);
  if (ex.k !== 'add') return ex;
  if (syms.length > 1) notes.push('With several variables, only common factors are taken out.');
  const terms = ex.t;
  let num = 0n, den = 1n;
  for (const t of terms) { const [c] = X.splitCoef(t); num = R.bgcd(num, c.n); den = R.blcm(den, c.d); }
  const first = X.splitCoef(displayOrder(terms)[0]!)[0];
  let content = R.q(first.n < 0n ? -num : num, den);
  const mono: Expr[] = [];
  for (const s of syms) {
    let min: bigint | null = null;
    for (const t of terms) {
      const fs = t.k === 'mul' ? t.f : [t];
      const f = fs.find((g) => (g.k === 'sym' && g.n === s) || (g.k === 'pow' && g.b.k === 'sym' && g.b.n === s));
      const e = !f ? 0n : f.k === 'sym' ? 1n : f.k === 'pow' && f.e.k === 'num' && R.isInt(f.e.q) && f.e.q.n > 0n ? f.e.q.n : 0n;
      min = min === null || e < min ? e : min;
    }
    if (min && min > 0n) mono.push(X.pow(X.sym(s), X.num(R.q(min))));
  }
  if (R.isZero(content)) content = R.ONE;
  const outside = X.simpMul([X.num(content), ...mono]);
  if (X.isOneE(outside)) return p;
  const inside = X.simpAdd(terms.map((t) => X.div(t, outside)));
  return X.simpMul([outside, inside]);
}
function factorExpr(e: Expr, hint: string | undefined, field: OpInput['field'], notes: string[]): Expr {
  const [N, D] = X.together(e);
  const fN = factorPart(N, hint, field, notes);
  if (X.isOneE(D)) return fN;
  return X.simpMul([fN, X.simpPow(factorPart(D, hint, field, notes), X.MINUS_ONE)]);
}
/** One fraction N/D, with the polynomial gcd cancelled when both are polynomials in one variable. */
function commonDenominator(e: Expr): [Expr, Expr] {
  let [N, D] = X.together(e);
  N = X.expand(N); D = X.expand(D);
  const syms = [...new Set([...X.freeSyms(N), ...X.freeSyms(D)])];
  if (syms.length === 1) {
    const v = syms[0]!;
    const pN = P.toP(N, v), pD = P.toP(D, v);
    if (pN && pD && pN.length && P.deg(pD) >= 1) {
      const g = P.pGcd(pN, pD);
      if (P.deg(g) >= 1) { N = P.fromP(P.pDivMod(pN, g)[0], v); D = P.fromP(P.pDivMod(pD, g)[0], v); }
      // a numerical denominator moves into the numerator's coefficients
      if (D.k === 'num') return [X.div(N, D), X.ONE];
    }
  }
  return [N, D];
}
function partialFractions(e: Expr, x: string, notes: string[]): Expr {
  const [N0, D0] = X.together(e);
  const pN0 = P.toP(N0, x), pD0 = P.toP(D0, x);
  if (!pN0 || !pD0) throw new AlgebraError(`Partial fractions need a fraction of polynomials in ${x} with numerical coefficients.`, 'invalid');
  const g = P.pGcd(pN0, pD0);
  const pN = P.pDivMod(pN0, g)[0], pD = P.pDivMod(pD0, g)[0];
  const [quo, rem] = P.pDivMod(pN, pD);
  const fz = P.factorQ(pD);
  if (!fz.complete) notes.push('The factor search reached its limit: some factors may not be split.');
  const pieces: { f: P.P; k: number; names: string[] }[] = [];
  let count = 0;
  for (const { f, m } of fz.factors) for (let k = 1; k <= m; k++) pieces.push({ f, k, names: Array.from({ length: P.deg(f) }, () => `__a${count++}`) });
  if (!rem.length || P.deg(pD) < 1) return X.simplify(e);
  // rem = Σ A·(D / fᵏ) with D = content·Π f^m
  const Dfull = pD;
  let sum: Expr = X.ZERO;
  for (const pc of pieces) {
    const cof = P.pDivMod(Dfull, P.pPow(pc.f, pc.k))[0];
    const A = X.simpAdd(pc.names.map((n, j) => X.mul(X.sym(n), X.pow(X.sym(x), X.int(j)))));
    sum = X.add(sum, X.mul(A, P.fromP(cof, x)));
  }
  const names = pieces.flatMap((p) => p.names);
  const eqs = X.polyCoeffs(X.sub(sum, P.fromP(rem, x)), x) ?? [];
  const lf = S.linearForm(eqs, names);
  if (!lf) throw new AlgebraError('The partial fractions could not be set up.', 'unsupported');
  const sol = S.gaussJordan(lf.A, lf.b, names);
  const terms: Expr[] = [P.fromP(quo, x)];
  for (const pc of pieces) {
    const A = X.simplify(X.substitute(X.simpAdd(pc.names.map((n, j) => X.mul(X.sym(n), X.pow(X.sym(x), X.int(j))))), sol.values));
    if (X.isZero(A)) continue;
    terms.push(X.simpMul([A, X.simpPow(P.fromP(pc.f, x), X.int(-pc.k))]));
  }
  return X.simpAdd(terms);
}

// ---- running an operation ---------------------------------------------------------------------------------------------------------
function solveLines(r: S.Solved, x: string, digits: number, asValues: boolean, repeat: boolean): { lines: Line[]; notes: string[] } {
  const lines: Line[] = [];
  const notes = [...r.notes];
  const approx = r.approx ? digits : undefined;
  if (r.kind === 'set') { lines.push({ e: { k: 'set', v: x, iv: r.set ?? [] }, approx }); if (!r.set?.length) notes.push('No solution.'); return { lines, notes }; }
  if (r.kind === 'all') { lines.push({ e: { k: 'set', v: x, iv: [{ lo: null, hi: null, loIn: false, hiIn: false }] } }); notes.push('Every value is a solution (where the expression is defined).'); return { lines, notes }; }
  r.sols.forEach((v, i) => {
    const m = r.mult[i] ?? 1;
    for (let k = 0; k < (repeat ? m : 1); k++) lines.push({ e: asValues ? v : X.rel('=', X.sym(x), v), approx });
    if (m > 1 && !repeat) notes.push(`${show(v)} is a root of multiplicity ${m}.`);
  });
  for (const u of r.unsolved) lines.push({ e: u });
  if (!lines.length) notes.push('No solution.');
  return { lines, notes };
}

export function runOp(id: string, input0: OpInput): OpResult {
  const def = OP_BY_ID.get(id);
  if (!def) throw new AlgebraError('This operation is not available.', 'invalid');
  if (!input0.exprs.length) throw new AlgebraError('Enter an expression, or connect an NES object.', 'invalid');
  const prev = X.CTX.angle;
  X.CTX.angle = def.needs.includes('angle') ? input0.angle : 'rad';
  try {
    // connected variables are filled in, except the unknowns this operation works on
    // (the same rule the setting pins use, see vars.ts: the setting, else x or the only variable there is, in each expression)
    const rowsOf = [...input0.exprs, ...(input0.expr2 ? [input0.expr2] : [])];
    const protect = unknownsOf(
      { needsVar: def.needs.includes('var'), needsVars: def.needs.includes('vars'), ode: def.id === 'ode', explicit: input0.vars, dep: input0.dep },
      rowsOf.map((r) => [...X.freeSyms(r)].filter((n) => !n.startsWith('__') && n !== input0.dep)),
    );
    const bind = new Map([...input0.bind].filter(([k]) => !protect.has(k)));
    const sub = (e: Expr) => (bind.size ? X.substitute(e, bind) : X.simplify(e));
    const input: OpInput = { ...input0, exprs: input0.exprs.map(sub), expr2: input0.expr2 ? sub(input0.expr2) : null, constraints: input0.constraints.map(sub), ics: input0.ics.map(sub) };
    const notes: string[] = [];
    const lines: Line[] = [];
    const so = (over: Partial<S.SolveOptions> = {}): S.SolveOptions => ({ domain: input.domain, mode: input.mode, digits: input.digits, lo: input.lo, hi: input.hi, constraints: def.needs.includes('constraints') ? input.constraints : [], ...over });
    if (def.system) {
      const vars = input.vars.length ? input.vars : [...new Set(input.exprs.flatMap((e) => [...X.freeSyms(e)]))].sort();
      const r = S.solveSystem(input.exprs, vars, so(def.id === 'linsys' ? { mode: 'exact' } : {}), def.id === 'linsys');
      notes.push(...r.notes);
      for (const s of r.solutions) lines.push({ e: { k: 'list', v: vars.map((v) => X.rel('=', X.sym(v), s.get(v) ?? X.sym(v))) }, approx: r.approx ? input.digits : undefined });
      if (r.kind === 'none') notes.push('No solution.');
      return { lines, notes, exact: !r.approx };
    }
    let exact = true;
    for (const e of input.exprs) {
      const x = def.id === 'ode' ? (input.vars[0] || 'x') : def.needs.includes('var') ? pickVar(input, e) : '';
      switch (def.id) {
        case 'simplify': lines.push({ e: X.simplify(e) }); break;
        case 'solve': case 'domsolve': case 'nsolve': case 'csolve': case 'zeros': case 'czeros': {
          const over: Partial<S.SolveOptions> = def.id === 'nsolve' ? { mode: 'numeric', domain: 'real' } : def.id === 'csolve' || def.id === 'czeros' ? { domain: 'complex' } : {};
          const eq = def.id === 'zeros' || def.id === 'czeros' ? (e.k === 'rel' ? (() => { throw new AlgebraError('Zeros takes an expression, not an equation. Use Solve for equations.', 'invalid'); })() : e) : e;
          const r = S.solveEquation(eq, x, so(over));
          exact &&= !r.approx;
          const out = solveLines(r, x, input.digits, def.id === 'zeros' || def.id === 'czeros', false);
          lines.push(...out.lines); notes.push(...out.notes);
          break;
        }
        case 'ode': {
          const r = S.solveODE(e, input.dep || 'y', x, input.ics);
          lines.push({ e: r.solution }); notes.push(...r.notes);
          break;
        }
        case 'expand': lines.push({ e: X.expand(e) }); break;
        case 'factor': lines.push({ e: factorExpr(e, input.vars[0], input.field, notes) }); break;
        case 'together': { const [N, D] = commonDenominator(e); lines.push({ e: X.isOneE(D) ? N : { k: 'mul', f: [N, { k: 'pow', b: D, e: X.MINUS_ONE }] } }); break; }
        case 'numer': case 'denom': { const [N, D] = commonDenominator(e); lines.push({ e: def.id === 'numer' ? N : D }); break; }
        case 'propfrac': {
          const s = X.simplify(e);
          if (s.k === 'num') {
            const w = R.truncQ(s.q), r = R.sub(s.q, R.q(w));
            // the mixed number is a display form: 5 + 3/4 is held unsimplified so it is not added back together
            lines.push({ e: R.isZero(r) || w === 0n ? s : { k: 'add', t: [X.int(w), X.num(r)] } });
            break;
          }
          const [N0, D0] = X.together(s);
          const pN = P.toP(N0, x), pD = P.toP(D0, x);
          if (!pN || !pD) throw new AlgebraError(`Proper fraction needs a number or a fraction of polynomials in ${x}.`, 'invalid');
          const [q, r] = P.pDivMod(pN, pD);
          lines.push({ e: X.simpAdd([P.fromP(q, x), X.simpMul([P.fromP(r, x), X.simpPow(P.fromP(pD, x), X.MINUS_ONE)])]) });
          break;
        }
        case 'extract': {
          const s = X.simplify(e);
          if (input.part === 'terms') { const ts = s.k === 'add' ? displayOrder(s.t) : [s]; lines.push({ e: { k: 'list', v: ts } }); break; }
          if (input.part === 'factors') { const fs = s.k === 'mul' ? s.f : [s]; lines.push({ e: { k: 'list', v: fs } }); break; }
          const [N, D] = commonDenominator(s);
          lines.push({ e: input.part === 'numerator' ? N : D });
          break;
        }
        case 'pquo': case 'prem': {
          if (!input.expr2) throw new AlgebraError('Enter the divisor D(x) in the Second expression setting.', 'invalid');
          const [q, r] = P.pDivMod(needP(e, x), needP(input.expr2, x));
          lines.push({ e: P.fromP(def.id === 'pquo' ? q : r, x) });
          break;
        }
        case 'proots': {
          const r = S.solveEquation(e, x, so());
          exact &&= !r.approx;
          const out = solveLines(r, x, input.digits, true, true);
          lines.push(...out.lines); notes.push(...out.notes);
          break;
        }
        case 'pcoeffs': {
          const c = X.polyCoeffs(X.simplify(e), x);
          if (!c) throw new AlgebraError(`This is not a polynomial in ${x}.`, 'invalid');
          lines.push({ e: { k: 'list', v: c.length ? c.slice().reverse() : [X.ZERO] } });
          break;
        }
        case 'pdeg': {
          const c = X.polyCoeffs(X.simplify(e), x);
          if (!c) throw new AlgebraError(`This is not a polynomial in ${x}.`, 'invalid');
          if (!c.length) { lines.push({ e: { k: 'inf', s: -1 } }); notes.push('The zero polynomial has degree −∞ by convention.'); }
          else lines.push({ e: X.int(c.length - 1) });
          break;
        }
        case 'pgcd': case 'plcm': {
          if (!input.expr2) throw new AlgebraError('Enter the second polynomial in the Second expression setting.', 'invalid');
          const a = needP(e, x), b = needP(input.expr2, x);
          lines.push({ e: normalP(def.id === 'pgcd' ? P.pGcd(a, b) : P.pLcm(a, b), x) });
          break;
        }
        case 'partfrac': lines.push({ e: partialFractions(X.simplify(e), x, notes) }); break;
        case 'cre': lines.push({ e: X.simplify(T.split(e)[0]) }); break;
        case 'cim': lines.push({ e: X.simplify(T.split(e)[1]) }); break;
        case 'cconj': lines.push({ e: X.simplify(T.conj(e)) }); break;
        case 'carg': lines.push({ e: X.simplify(T.carg(e)) }); break;
        case 'cabs': lines.push({ e: X.simplify(T.cabs(e)) }); break;
        case 'texpand': lines.push({ e: T.texpand(e) }); break;
        case 'tcollect': { const r = T.tcollect(e); if (r.left) notes.push('Powers in denominators are left as they are.'); lines.push({ e: r.e }); break; }
        case 'tosincos': lines.push({ e: T.toSinCos(e) }); break;
        case 'tosin': case 'tocos': { const r = T.toOne(e, def.id === 'tosin' ? 'sin' : 'cos'); if (r.odd) notes.push('Odd powers cannot be converted with the Pythagorean identity and are left as they are.'); lines.push({ e: r.e }); break; }
        case 'totan': { const r = T.toTan(e); notes.push('Valid where cos ≠ 0.'); if (r.left) notes.push('Odd powers of cos are left as they are.'); lines.push({ e: r.e }); break; }
        case 'gcd': case 'lcm': {
          if (!input.expr2) throw new AlgebraError('Enter the second number in the Second expression setting.', 'invalid');
          const a = qOf(e, 'The first value'), b = qOf(input.expr2, 'The second value');
          const g = R.q(R.bgcd(a.n, b.n), R.blcm(a.d, b.d)), l = R.q(R.blcm(a.n, b.n), R.bgcd(a.d, b.d));
          lines.push({ e: X.num(def.id === 'gcd' ? g : l) });
          break;
        }
        case 'remainder': {
          if (!input.expr2) throw new AlgebraError('Enter the divisor in the Second expression setting.', 'invalid');
          const a = qOf(e, 'The dividend'), b = qOf(input.expr2, 'The divisor');
          if (R.isZero(b)) throw new AlgebraError('Division by zero.', 'undefined');
          lines.push({ e: X.num(R.sub(a, R.mul(b, R.q(R.truncQ(R.div(a, b)))))) });
          break;
        }
        case 'factorial': lines.push({ e: X.simpFn('fact', [X.int(intOf(e, 'n'))]) }); break;
        case 'isprime': {
          const r = P.isPrime(intOf(e, 'The number'));
          if (!r.certain) notes.push('Probable prime: passes 13 Miller–Rabin rounds, which is a proof only below 3.3 · 10²⁴.');
          return { lines: [{ e: X.sym(r.prime ? 'true' : 'false') }], notes, bool: r.prime, exact: r.certain };
        }
        case 'iseven': case 'isodd': {
          const s = X.simplify(e);
          if (s.k === 'rel' || s.k === 'list' || s.k === 'set') throw new AlgebraError(`${def.label} takes a number, not an equation or a list.`, 'invalid');
          if (s.k !== 'num' && X.freeSyms(s).size) {
            // a symbolic value: its parity cannot be known, so the answer is unresolved and no true/false is invented
            const names = symbolList(s);
            notes.push(`Unresolved: ${names} ${names.includes(',') ? 'have' : 'has'} no value, so whether ${show(s)} is ${def.id === 'iseven' ? 'even' : 'odd'} cannot be decided.`);
            return { lines: [{ e: X.sym('?') }], notes, unresolved: true, exact: true };
          }
          if (s.k !== 'num' || !R.isInt(s.q)) throw new AlgebraError(`${def.label} needs a whole number: ${show(s)} is not one (it is not truncated or rounded).`, 'invalid');
          const even = s.q.n % 2n === 0n;
          const yes = def.id === 'iseven' ? even : !even;
          return { lines: [{ e: X.sym(yes ? 'true' : 'false') }], notes, bool: yes, exact: true };
        }
        case 'square': case 'cube': {
          const s = X.simplify(e);
          if (s.k === 'rel' || s.k === 'list' || s.k === 'set') throw new AlgebraError(`${def.label} takes a number or an expression, not an equation or a list.`, 'invalid');
          lines.push({ e: X.simplify(X.pow(s, X.int(def.id === 'square' ? 2 : 3))) });
          break;
        }
        case 'round': {
          const s = X.simplify(e);
          const scale = R.q(10n ** BigInt(input.places));
          const v = s.k === 'num' ? s.q : (approxC(s, input.places + 40).re);
          if (s.k !== 'num' && (X.freeSyms(s).size || X.hasI(s))) throw new AlgebraError('Only a real number can be rounded.', 'invalid');
          lines.push({ e: X.num(R.div(R.q(R.roundQ(R.mul(v, scale))), scale)) });
          break;
        }
        case 'floor': case 'ceil': lines.push({ e: X.simpFn(def.id, [X.simplify(e)]) }); break;
        case 'approx': {
          const s = X.simplify(e);
          if (X.freeSyms(s).size) throw unresolved('Convert to decimal', s);
          const v = approxC(s, input.digits);
          lines.push({ e: X.simpAdd([X.num(v.re), X.simpMul([X.num(v.im), X.I])]), approx: input.digits });
          exact = false;
          break;
        }
        case 'todeg': lines.push({ e: X.simplify(X.mul(e, X.int(180), X.pow(X.PI, X.MINUS_ONE))) }); break;
        case 'torad': lines.push({ e: X.simplify(X.mul(e, X.PI, X.frac(1, 180))) }); break;
        default: throw new AlgebraError('This operation is not available.', 'invalid');
      }
    }
    const single = lines.length === 1 ? lines[0]! : undefined;
    const value = single && single.e.k === 'num' ? single : undefined;
    return { lines, notes: [...new Set(notes)], value, exact };
  } finally { X.CTX.angle = prev; }
}
