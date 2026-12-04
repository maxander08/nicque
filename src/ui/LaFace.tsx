// The face of the Linear Algebra Engine: the operation written out with its matrices and its result (det( [4 1; 2 3] ) = 10), or, when a
// vector is wired in, that vector drawn in 2D or 3D. The matrix and vector steppers keep their own row at the bottom, clear of the result.
import { useMemo } from 'react';
import { NesView } from '../nes/NesUI';
import { typeset } from '../nes/typeset';
import { op, type Row } from '../nes/model';
import type { LaShow } from '../core/linalgshow';
import { VectorPlot, type PlotVector } from './VectorPlot';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import type { NodeInst } from '../core/types';

const GAP = 10;
/** The operation and its result: on one line when it fits (at a size that can be read), otherwise “= result” under the operation. */
export function LaLines({ show, avail, sizes = [15, 14, 13, 12], dim }: { show: LaShow; avail: number; sizes?: number[]; dim?: boolean }) {
  const lay = useMemo(() => {
    const rhs: Row = show.join ? [op('='), ...show.rhs] : show.rhs;
    const at = (size: number) => { const a = typeset(show.lhs, size), b = typeset(rhs, size); const pad = Math.max(2, size * 0.12); return { size, a, b, wa: a.box.w + 2 * pad, wb: b.box.w + 2 * pad }; };
    if (show.join) for (const s of sizes) { const m = at(s); if (m.wa + GAP + m.wb <= avail) return { inline: true, m, rhs }; }
    // stacked: the largest size at which the wider line fits, never below the smallest
    for (const s of sizes) { const m = at(s); if (Math.max(m.wa, m.wb) <= avail) return { inline: false, m, rhs }; }
    return { inline: false, m: at(sizes[sizes.length - 1]), rhs };
  }, [show, avail, sizes]);
  const { m, rhs } = lay;
  // Sit both parts on one baseline: each is pushed down by how much less ascent it has than the taller one.
  const top = Math.max(m.a.box.a, m.b.box.a);
  return (
    <div className={`la-eq${lay.inline ? ' inline' : ''}`} data-i18n-exempt="math">
      <span className="la-lhs" style={lay.inline ? { marginTop: top - m.a.box.a } : undefined}><NesView row={show.lhs} size={m.size} /></span>
      <span className={`la-rhs${dim ? ' ph' : ''}`} style={lay.inline ? { marginTop: top - m.b.box.a } : undefined}><NesView row={rhs} size={m.size} /></span>
    </div>
  );
}

export function LaFace({ node, show, hasResult, vectors, dim, ro, width, steps }: {
  node: NodeInst; show: LaShow; hasResult: boolean; vectors?: PlotVector[]; dim: '2d' | '3d'; ro: boolean; width: number; steps: React.ReactNode;
}) {
  const avail = width - 28;
  const plot = !!vectors?.length;
  return (
    <div className={`meter-wrap la-face${plot ? ' plot' : ''}`}>
      <div className="la-body">
        {plot && <VectorPlot vectors={vectors!} dim={dim} />}
        {plot ? <LaLines show={show} avail={avail} sizes={[11, 10]} dim={!hasResult} /> : <LaLines show={show} avail={avail} dim={!hasResult} />}
      </div>
      {!ro && steps}
      {!ro && plot && (
        <button type="button" className={`expand dim la-dim${dim === '3d' ? ' on' : ''}`} data-interactive aria-pressed={dim === '3d'}
          aria-label={dim === '3d' ? tr('Show the graph in 2D') : tr('Show the graph in 3D')} title={dim === '3d' ? tr('Show the graph in 2D') : tr('Show the graph in 3D')}
          onClick={() => useStore.getState().setNodeParams(node.id, { dim: dim === '3d' ? '2d' : '3d' }, 'dim')}>
          <span className="dim-label" aria-hidden="true">{dim === '3d' ? '3D' : '2D'}</span>
        </button>
      )}
    </div>
  );
}
