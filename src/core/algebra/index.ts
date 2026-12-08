// The NES Algebra Engine: exact symbolic algebra on NES values. See the files of this folder:
//   rational.ts  exact BigInt rationals          expr.ts   the canonical Expr, simplification, expansion, substitution, d/dx
//   parse.ts     text → Expr                     print.ts  Expr → text
//   nes.ts       NES rows ⇄ Expr                  poly.ts   polynomials over ℚ: division, gcd, factoring, Sturm root isolation
//   numeric.ts   arbitrary-precision approximation (BigInt fixed point)
//   solve.ts     equations, inequalities, systems, linear ODEs     trig.ts  trigonometric rewriting, complex parts
//   ops.ts       the operation table and runner used by the Algebra Engine module
import './numeric'; // registers the numerical hook used by the simplifier (floor of √2, zero tests among radicals)

export { AlgebraError, type Q, parseQ, qText, qDecimal } from './rational';
export { type Expr, simplify, expand, substitute, freeSyms, key, same, isZeroExpr } from './expr';
export { parse, parseList, parseNames, parseNamesSafe } from './parse';
export { show } from './print';
export { rowToExpr, exprToRows, valueToExpr, type NesRow, type NesNode } from './nes';
export { approxC, decimalText } from './numeric';
export { CATEGORIES, OPS, OP_BY_ID, opsOf, runOp, type Category, type Need, type OpDef, type OpInput, type OpResult, type Line } from './ops';
export { MAX_VARS, VAR_PREFIX, varKey, isVarKey, nameOfKey, analyse, namesOfRow, looseNames, unknownsOf, type UnknownSpec, type VariableAnalysis } from './vars';
export { resolveBindings, checkAssignable, SOURCES, type Source, type Sources, type Resolution } from './resolve';
export { symbolName } from './nes';
