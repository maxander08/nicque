// The face of the Linear Algebra Engine: the operation written out with its matrices and its result (det( [4 1; 2 3] ) = 10), or, when a
// vector is wired in, that vector drawn in 2D or 3D. The matrix and vector steppers keep their own row at the bottom, clear of the result.
import { useMemo } from 'react';
import { NesView } from '../nes/NesUI';
import { typeset } from '../nes/typeset';
import { id, op, type Row } from '../nes/model';
import type { LaShow } from '../core/linalgshow';
import { VectorPlot, type PlotVector } from './VectorPlot';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { Icon } from './icons';
import type { NodeInst } from '../core/types';

/** Type sizes tried, largest first. Below the last one the expression is shrunk in half-point steps (never past MIN_SIZE) before anything is clipped. */
const SIZES = [15, 14, 13, 12, 11, 10];
const MIN_SIZE = 6;
const PLOT_SIZES = [11, 10];
/** The smallest size at which the whole equation is still preferred on one line over a larger, stacked one. */
const INLINE_MIN = 12;
/** While there is no result yet, the layout leaves room for a short one (like “= −56”), so the unresolved and resolved faces share a composition. */
const RESERVE: Row = [op('='), id('?'), id('?'), id('?')];

/** The operation and its result, typeset as one mathematical expression.
 *  Layout: the one-line form “operation = result” is kept for as long as it can be set at INLINE_MIN or larger; otherwise “= result” goes under the
 *  operation at the largest size that fits the node's content region (width and, when given, height), and only then does the type get smaller.
 *  On one line the two views are butted together and their facing side padding cancelled, so the “=” is spaced by the typesetter's own relation
 *  spacing and nothing else: the same clearance on both sides, and one baseline and one maths axis for the whole expression. */
export function LaLines({ show, avail, availH, sizes = SIZES, dim }: { show: LaShow; avail: number; availH?: number; sizes?: number[]; dim?: boolean }) {
  const lay = useMemo(() => {
    const rhs: Row = show.join ? [op('='), ...show.rhs] : show.rhs;
    const at = (size: number) => {
      const a = typeset(show.lhs, size), b = typeset(rhs, size), pad = Math.max(2, size * 0.12);
      const ha = a.box.a + a.box.d + 2 * pad, hb = b.box.a + b.box.d + 2 * pad;
      const wb = b.box.w + 2 * pad, wbFit = dim && show.join ? Math.max(wb, typeset(RESERVE, size).box.w + 2 * pad) : wb;
      return { size, pad, a, b, wa: a.box.w + 2 * pad, wb, wbFit, ha, hb, gap: Math.round(size * 0.5) };
    };
    const tall = (h: number) => availH === undefined || h <= availH;
    const oneLine = (m: ReturnType<typeof at>) => show.join && m.wa + m.wbFit - m.pad <= avail && tall(Math.max(m.ha, m.hb));
    const stacked = (m: ReturnType<typeof at>) => Math.max(m.wa, m.wb) <= avail && tall(m.ha + m.gap + m.hb);
    // with a height to respect, keep shrinking past the ladder in half-point steps; without one (the vector plot above) the ladder is all there is
    const last = sizes[sizes.length - 1];
    const ladder = availH === undefined ? sizes : [...sizes, ...Array.from({ length: Math.max(0, Math.floor((last - MIN_SIZE) * 2)) }, (_, k) => last - 0.5 * (k + 1))];
    for (const s of ladder) if (s >= (availH === undefined ? 0 : INLINE_MIN)) { const m = at(s); if (oneLine(m)) return { inline: true, m, rhs }; }
    for (const s of ladder) { const m = at(s); if (oneLine(m)) return { inline: true, m, rhs }; if (stacked(m)) return { inline: false, m, rhs }; }
    return { inline: false, m: at(ladder[ladder.length - 1]), rhs };
  }, [show, avail, availH, sizes, dim]);
  const { m, rhs } = lay;
  // Sit both parts on one baseline: each is pushed down by how much less ascent it has than the taller one.
  const top = Math.max(m.a.box.a, m.b.box.a);
  return (
    <div className={`la-eq${lay.inline ? ' inline' : ''}`} data-i18n-exempt="math" style={lay.inline ? undefined : { gap: m.gap }}>
      <span className="la-lhs" style={lay.inline ? { marginTop: top - m.a.box.a, marginRight: -m.pad } : undefined}><NesView row={show.lhs} size={m.size} /></span>
      <span className={`la-rhs${dim ? ' ph' : ''}`} style={lay.inline ? { marginTop: top - m.b.box.a } : undefined}><NesView row={rhs} size={m.size} /></span>
    </div>
  );
}

export function LaFace({ node, show, hasResult, vectors, dim, cat, ro, width, height, steps, onOpen }: {
  node: NodeInst; show: LaShow; hasResult: boolean; vectors?: PlotVector[]; dim: '2d' | '3d'; cat: 'matrix' | 'vector'; ro: boolean; width: number; height?: number; steps: React.ReactNode; onOpen?: () => void;
}) {
  const avail = width - 28;
  // The content region: the node less its header (32px), its bottom margin (12px), its border (2px), the row the steppers use (24px) and a little air under the header (4px).
  const availH = height === undefined ? undefined : Math.max(40, height - 74);
  const plot = !!vectors?.length;
  const set = (patch: Record<string, unknown>, key: string) => useStore.getState().setNodeParams(node.id, patch, key);
  // The buttons stack up the right-hand edge from the bottom, 21 px apart, exactly as on the Calculus Engine: full size, 2D/3D, operation type.
  let slot = 0;
  const at = () => ({ bottom: slot++ * 21 });
  const catName = cat === 'vector' ? tr('Vector operations') : tr('Matrix operations'), catNext = cat === 'vector' ? tr('Matrix operations') : tr('Vector operations');
  const catTip = tr('Operation type: {name}. Press for {next}.', { name: catName, next: catNext });
  return (
    <div className={`meter-wrap la-face${plot ? ' plot' : ''}`}>
      <div className="la-body">
        {plot && <VectorPlot vectors={vectors!} dim={dim} />}
        {plot ? <LaLines show={show} avail={avail} sizes={PLOT_SIZES} dim={!hasResult} /> : <LaLines show={show} avail={avail} availH={availH} dim={!hasResult} />}
      </div>
      {!ro && steps}
      {!ro && plot && onOpen && <button type="button" className="expand" style={at()} data-interactive aria-label={tr('Open graph full size')} title={tr('Open graph full size')} onClick={onOpen}><Icon name="expand" /></button>}
      {!ro && plot && (
        <button type="button" className={`expand dim la-dim${dim === '3d' ? ' on' : ''}`} style={at()} data-interactive aria-pressed={dim === '3d'}
          aria-label={dim === '3d' ? tr('Show the graph in 2D') : tr('Show the graph in 3D')} title={dim === '3d' ? tr('Show the graph in 2D') : tr('Show the graph in 3D')}
          onClick={() => set({ dim: dim === '3d' ? '2d' : '3d' }, 'dim')}>
          <span className="dim-label" aria-hidden="true">{dim === '3d' ? '3D' : '2D'}</span>
        </button>
      )}
      {!ro && (
        <button type="button" className={`expand la-cat${cat === 'vector' ? ' on' : ''}`} style={at()} data-interactive aria-pressed={cat === 'vector'} aria-label={catTip} title={catTip}
          onClick={() => set({ cat: cat === 'vector' ? 'matrix' : 'vector' }, 'cat')}>
          <Icon key={cat} name={cat === 'vector' ? 'catVector' : 'catMatrix'} />
        </button>
      )}
    </div>
  );
}
