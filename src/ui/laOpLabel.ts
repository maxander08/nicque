// What the Linear Algebra Engine is doing, written as it would be on paper: det(A), A⁻¹, A + B, A x = b … It is drawn on the module's
// face from the settings alone (Operation, Operand A and B, Scalar), so it is there before the first Run and follows every change.
import { fromPlain } from '../nes/convert';
import { fn, group, id, num, op, pow, sub, type Row } from '../nes/model';
import { laItems, laOp } from '../core/modules/engines';
import type { Params } from '../core/types';
import { vecOpDef } from '../core/vecops';

const call = (name: string, ...args: string[]): Row => {
  const inner: Row = [];
  args.forEach((a, i) => { if (i) inner.push(op(',')); inner.push(id(a)); });
  return [fn(name), group(inner)];
};

export function laOpRow(p: Params): Row {
  if (p.cat === 'vector') { const d = vecOpDef(p.vop); return call(d.sym, ...(laItems(p).filter((i) => i.vec).slice(0, 2).map((i) => i.name))); }
  const items = laItems(p), names = items.map((i) => i.name);
  const pick = (v: unknown, d: string) => (typeof v === 'string' && names.includes(v) ? v : d);
  const a = pick(p.a, names[0]), b = pick(p.b, names[1] ?? names[0]);
  const scalar = typeof p.s === 'string' && p.s.trim() ? fromPlain(p.s.trim().slice(0, 24)).row : [id('s')];
  const A = id(a), B = id(b);
  switch (laOp(p)) {
    case 'add': return [A, op('+'), B];
    case 'subtract': return [A, op('−'), B];
    case 'multiply': return [A, op('·'), B];
    case 'scalar': return [...scalar, op('·'), A];
    case 'transpose': return [pow([A], [id('T')])];
    case 'inverse': return [pow([A], [op('−'), num('1')])];
    case 'det': return call('det', a);
    case 'rank': return call('rank', a);
    case 'trace': return call('tr', a);
    case 'ref': return call('REF', a);
    case 'rref': return call('RREF', a);
    case 'rowop': return call('rowop', a);
    case 'solve': return [A, id('x'), op('='), B];
    case 'nullspace': return call('null', a);
    case 'colspace': return call('col', a);
    case 'rowspace': return call('row', a);
    case 'independence': return call('span', a);
    case 'eigen': return call('eig', a);
    case 'charpoly': return call('charpoly', a);
    case 'diagonalize': return call('diag', a);
    case 'lu': return call('LU', a);
    case 'qr': return call('QR', a);
    case 'svd': return call('SVD', a);
    case 'leastsquares': return call('lstsq', a, b);
    case 'gramschmidt': return call('GS', a);
    case 'projection': return [sub([fn('proj')], [A]), group([B])];
    case 'changebasis': return [sub([group([B], '[', ']')], [A])];
    case 'power': return [pow([A], scalar)];
    case 'hadamard': return call('hadamard', a, b);
    case 'kronecker': return call('kron', a, b);
    case 'minors': return call('minors', a);
    case 'cofactors': return call('cof', a);
    case 'adjugate': return call('adj', a);
    case 'pinv': return [pow([A], [op('+')])];
    case 'mnorm': return [group([A], '‖', '‖')];
    case 'cond': return call('cond', a);
    case 'properties': return call('props', a);
    case 'cholesky': return call('chol', a);
    case 'definite': return call('def', a);
    case 'cramer': return call('cramer', a, b);
  }
}
