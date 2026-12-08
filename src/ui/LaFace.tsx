// The face of the Linear Algebra Engine: the operation written out with its matrices and its result (det( [4 1; 2 3] ) = 10), or, when a
// vector is wired in, that vector drawn in 2D or 3D above it. It is built on the same EngineFace as the Calculus Engine (graph pane, divider,
// expression pane, stepper row, button column), so the two have one geometry. The steppers keep their own row, clear of the result.
import { useMemo } from 'react';
import { NesPair, NesView } from '../nes/NesUI';
import { typeset } from '../nes/typeset';
import { id, op, type Row } from '../nes/model';
import type { LaShow } from '../core/linalgshow';
import { VectorPlot, type PlotVector } from './VectorPlot';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { Icon } from './icons';
import { EngineButtons, EngineFace } from './EngineFace';
import { ENGINE_EQ_SIZES, ENGINE_LINES_MIN, engineExprBox, engineLadder } from './EngineMath';
import type { NodeInst } from '../core/types';

/** Type sizes tried, largest first: the ladder both Engines share (EngineMath.ts). Below its last rung the expression is shrunk in half-point
 *  steps (never past ENGINE_EQ_MIN) before anything is clipped. */
const SIZES = ENGINE_EQ_SIZES;
/** The smallest size at which the whole equation is still preferred on one line over a larger, stacked one. */
const INLINE_MIN = ENGINE_LINES_MIN;
/** While there is no result yet, the layout leaves room for a short one (like “= −56”), so the unresolved and resolved faces share a composition. */
const RESERVE: Row = [op('='), id('?'), id('?'), id('?')];

/** The operation and its result, typeset as one mathematical expression.
 *  Layout: the one-line form “operation = result” is kept for as long as it can be set at INLINE_MIN or larger; otherwise “= result” goes under the
 *  operation at the largest size that fits the node's content region (width and, when given, height), and only then does the type get smaller.
 *  On one line the two views are butted together and their facing side padding cancelled, so the “=” is spaced by the typesetter's own relation
 *  spacing and nothing else: the same clearance on both sides, and one baseline and one maths axis for the whole expression. */
export function LaLines({ show, avail, availH, sizes = SIZES, dim, rel = '=' }: { show: LaShow; avail: number; availH?: number; sizes?: number[]; dim?: boolean; /** The relation joining the operation to its result (the Algebra Engine also uses ≈ and →). */ rel?: string }) {
  const lay = useMemo(() => {
    const rhs: Row = show.join ? [op(rel), ...show.rhs] : show.rhs;
    const at = (size: number) => {
      const a = typeset(show.lhs, size), b = typeset(rhs, size), pad = Math.max(2, size * 0.12);
      const ha = a.box.a + a.box.d + 2 * pad, hb = b.box.a + b.box.d + 2 * pad;
      const wb = b.box.w + 2 * pad, wbFit = dim && show.join ? Math.max(b.box.w, typeset(RESERVE, size).box.w) : b.box.w;
      // inline, the two halves are one svg: one pad at each end, nothing between them
      return { size, pad, a, b, wa: a.box.w + 2 * pad, wb, wi: a.box.w + wbFit + 2 * pad, ha, hb, gap: Math.round(size * 0.5) };
    };
    const tall = (h: number) => availH === undefined || h <= availH;
    const oneLine = (m: ReturnType<typeof at>) => show.join && m.wi <= avail && tall(Math.max(m.ha, m.hb));
    const stacked = (m: ReturnType<typeof at>) => Math.max(m.wa, m.wb) <= avail && tall(m.ha + m.gap + m.hb);
    // with a height to respect, keep shrinking past the ladder in half-point steps; without one (the vector plot above) the ladder is all there is
    const ladder = availH === undefined ? sizes : engineLadder(sizes);
    for (const s of ladder) if (s >= (availH === undefined ? 0 : INLINE_MIN)) { const m = at(s); if (oneLine(m)) return { inline: true, m, rhs }; }
    for (const s of ladder) { const m = at(s); if (oneLine(m)) return { inline: true, m, rhs }; if (stacked(m)) return { inline: false, m, rhs }; }
    return { inline: false, m: at(ladder[ladder.length - 1]), rhs };
  }, [show, avail, availH, sizes, dim, rel]);
  const { m, rhs } = lay;
  if (lay.inline) {
    // One svg for the whole equation: the operation and “= result” share a baseline, so the “=” is level with the middle of a matrix.
    return (
      <div className="la-eq inline" data-i18n-exempt="math">
        <NesPair lhs={show.lhs} rhs={rhs} size={m.size} lhsClass="la-lhs" rhsClass={`la-rhs eng-res${dim ? ' ph' : ''}`} />
      </div>
    );
  }
  return (
    <div className="la-eq" data-i18n-exempt="math" style={{ gap: m.gap }}>
      <span className="la-lhs"><NesView row={show.lhs} size={m.size} /></span>
      <span className={`la-rhs eng-res${dim ? ' ph' : ''}`}><NesView row={rhs} size={m.size} /></span>
    </div>
  );
}

export function LaFace({ node, show, hasResult, vectors, dim, cat, ro, width, height, steps, onOpen, sq }: {
  node: NodeInst; show: LaShow; hasResult: boolean; vectors?: PlotVector[]; dim: '2d' | '3d'; cat: 'matrix' | 'vector'; ro: boolean; width: number; height?: number; steps: React.ReactNode; onOpen?: () => void; sq?: boolean;
}) {
  const plot = !!vectors?.length;
  // The room the expression has: the same sums as the Calculus Engine's (EngineMath.ts), so an equation is fitted to the same pane on both.
  const { availW: avail, availH } = engineExprBox(width, height, { ro, graph: plot });
  const set = (patch: Record<string, unknown>, key: string) => useStore.getState().setNodeParams(node.id, patch, key);
  const catName = cat === 'vector' ? tr('Vector operations') : tr('Matrix operations'), catNext = cat === 'vector' ? tr('Matrix operations') : tr('Vector operations');
  const catTip = tr('Operation type: {name}. Press for {next}.', { name: catName, next: catNext });
  const dimTip = dim === '3d' ? tr('Show the graph in 2D') : tr('Show the graph in 3D');
  return (
    <EngineFace
      ctl={!ro}
      className={`la-face${plot ? ' plot' : ''}`}
      exprClassName="la-body"
      graphClassName="la-graph"
      graph={plot ? <VectorPlot vectors={vectors!} dim={dim} /> : undefined}
      expr={<LaLines show={show} avail={avail} availH={availH} dim={!hasResult} />}
    >
      {!ro && steps}
      {!ro && (
        // The same slots as the Calculus Engine: operation type where it has the view button, then 2D/3D, the shape, full size.
        <EngineButtons items={[
          { id: 'cat', cls: 'la-cat', pressed: cat === 'vector', label: catTip, onClick: () => set({ cat: cat === 'vector' ? 'matrix' : 'vector' }, 'cat'), children: <Icon key={cat} name={cat === 'vector' ? 'catVector' : 'catMatrix'} /> },
          plot && { id: 'dim', cls: 'dim la-dim', pressed: dim === '3d', label: dimTip, onClick: () => set({ dim: dim === '3d' ? '2d' : '3d' }, 'dim'), children: <span className="dim-label" aria-hidden="true">{dim === '3d' ? '3D' : '2D'}</span> },
          { id: 'shape', cls: 'shape', pressed: !!sq, label: sq ? tr('Return to the default shape') : tr('Make the module square'), onClick: () => useStore.getState().toggleSquare(node.id), children: <Icon key={sq ? 'tall' : 'sq'} name={sq ? 'shapeTall' : 'shapeSquare'} /> },
          plot && onOpen && { id: 'open', label: tr('Open graph full size'), onClick: onOpen, children: <Icon name="expand" /> },
        ]} />
      )}
    </EngineFace>
  );
}
