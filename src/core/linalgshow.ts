// The Linear Algebra Engine written out as on paper, with the matrices themselves in it: det( [4 1; 2 3] ) = 10, A + B = C …
// `lhs` is the operation, `rhs` what it gives. When both do not fit on one line the face puts `= rhs` under `lhs`.
import { fn, group, id, matrix, num, op, pow, sub, type Node, type Row } from '../nes/model';
import { fromPlain } from '../nes/convert';
import type { Item, LaOp } from './linalgop';
import type { VecOpDef } from './vecops';

export interface LaShow { lhs: Row; rhs: Row; /** false: the two are separate statements (A x = b, then x = …), never joined by “=” */ join: boolean }

/** An operand as the node it is drawn as: its matrix, or its vector (a column flagged as such). */
export function itemNode(it: Item): Node {
  const n = matrix(it.rows, it.cols, it.cells);
  if (it.vec) n.a = { ...n.a, k: 'vec' };
  return n;
}

export function laShow(opName: LaOp, a: Item, b: Item | undefined, scalar: string, main: Row | undefined): LaShow {
  const A = itemNode(a), B = b ? itemNode(b) : A;
  const call = (name: string, ...args: Node[]): Row => [fn(name), group(args.flatMap((n, i) => (i ? [op(','), n] : [n])))];
  const s = scalar.trim() ? fromPlain(scalar.trim().slice(0, 24)).row : [id('s')];
  const rhs: Row = main && main.length ? main : [id('?')];
  let lhs: Row;
  switch (opName) {
    case 'add': lhs = [A, op('+'), B]; break;
    case 'subtract': lhs = [A, op('−'), B]; break;
    case 'multiply': lhs = [A, op('·'), B]; break;
    case 'scalar': lhs = [...s, op('·'), A]; break;
    case 'transpose': lhs = [pow([A], [id('T')])]; break;
    case 'inverse': lhs = [pow([A], [op('−'), num('1')])]; break;
    case 'det': lhs = call('det', A); break;
    case 'rank': lhs = call('rank', A); break;
    case 'trace': lhs = call('tr', A); break;
    case 'ref': lhs = call('REF', A); break;
    case 'rref': lhs = call('RREF', A); break;
    case 'rowop': lhs = call('rowop', A); break;
    case 'solve': return { lhs: [A, id('x'), op('='), B], rhs: [id('x'), op('='), ...rhs], join: false };
    case 'nullspace': lhs = call('null', A); break;
    case 'colspace': lhs = call('col', A); break;
    case 'rowspace': lhs = call('row', A); break;
    case 'independence': lhs = call('span', A); break;
    case 'eigen': lhs = call('eig', A); break;
    case 'charpoly': lhs = call('charpoly', A); break;
    case 'diagonalize': lhs = call('diag', A); break;
    case 'lu': lhs = call('LU', A); break;
    case 'qr': lhs = call('QR', A); break;
    case 'svd': lhs = call('SVD', A); break;
    case 'leastsquares': lhs = call('lstsq', A, B); break;
    case 'gramschmidt': lhs = call('GS', A); break;
    case 'projection': lhs = [sub([fn('proj')], [id(a.name)]), group([B])]; break;
    case 'changebasis': lhs = [sub([group([B], '[', ']')], [id(a.name)])]; break;
    case 'power': lhs = [pow([A], s)]; break;
    case 'hadamard': lhs = call('hadamard', A, B); break;
    case 'kronecker': lhs = call('kron', A, B); break;
    case 'minors': lhs = call('minors', A); break;
    case 'cofactors': lhs = call('cof', A); break;
    case 'adjugate': lhs = call('adj', A); break;
    case 'pinv': lhs = [pow([A], [op('+')])]; break;
    case 'mnorm': lhs = [group([A], '‖', '‖')]; break;
    case 'cond': lhs = call('cond', A); break;
    case 'properties': lhs = call('props', A); break;
    case 'cholesky': lhs = call('chol', A); break;
    case 'definite': lhs = call('def', A); break;
    case 'cramer': return { lhs: call('cramer', A, B), rhs: [id('x'), op('='), ...rhs], join: false };
    default: lhs = call(String(opName), A);
  }
  return { lhs, rhs, join: true };
}

/** The same for a vector operation: the operands the operation reads, written the way it is on paper. */
export function vecShow(def: VecOpDef, items: { a?: Item; b?: Item; c?: Item; d?: Item; set: Item[] }, scalar: string, fun: string, main: Row | undefined): LaShow {
  const rhs: Row = main && main.length ? main : [id('?')];
  const call = (name: string, args: Node[]): Row => [fn(name), group(args.flatMap((n, i) => (i ? [op(','), n] : [n])))];
  const node = (it: Item | undefined): Node => (it ? itemNode(it) : id('?'));
  const A = node(items.a), B = node(items.b);
  const s: Row = scalar.trim() ? fromPlain(scalar.trim().slice(0, 24)).row : [id('c')];
  let lhs: Row;
  if (def.form === 'infix') lhs = [A, op(def.sym), B];
  else if (def.form === 'smul') lhs = [...s, op('·'), A];
  else if (def.form === 'sdiv') lhs = [A, op('÷'), ...s];
  else if (def.form === 'norm') lhs = [group([A], '‖', '‖')];
  else if (def.form === 'unit') lhs = [A, op('÷'), group([A], '‖', '‖')];
  else if (def.need === 'none') lhs = [fn(def.sym), group(fromPlain(fun.trim().slice(0, 32)).row)];
  else {
    const args = def.need === 'set' ? items.set.map(itemNode) : def.need === 'setT' ? [A, ...items.set.map(itemNode)] : [A, B, node(items.c), node(items.d)].slice(0, def.need === 'a' ? 1 : def.need === 'ab' ? 2 : def.need === 'abc' || def.need === 'abM' ? 3 : 4);
    lhs = call(def.sym, args);
  }
  return { lhs, rhs, join: true };
}

