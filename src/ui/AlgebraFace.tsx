// The face of the Algebra Engine: the operation, the result as structured mathematics (NES), and the first note.
import { NesView } from '../nes/NesUI';
import { EQUATION_SIZE } from '../nes/sizes';
import type { Row } from '../nes/model';
import { tr } from '../i18n';
import { algOp } from '../core/modules/algebra';
import './algebra.css';

export function AlgebraFace({ view, params, rows: maxRows = 3 }: { view: Record<string, unknown>; params: Record<string, unknown>; rows?: number }) {
  const label = String(view.label ?? algOp(params).label);
  const rows = Array.isArray(view.rows) ? (view.rows as Row[]) : null;
  const notes = Array.isArray(view.notes) ? (view.notes as string[]) : [];
  const shown = rows ? rows.slice(0, maxRows) : [];
  return (
    <div className="alg">
      <div className="alg-op">
        <span className="t" title={tr(label)}>{tr(label)}</span>
        {view.approx ? <span className="approx" title={tr('Approximate (decimal) result')}>≈</span> : null}
      </div>
      <div className="alg-rows" data-i18n-exempt="math">
        {rows === null ? null : shown.length ? shown.map((r, i) => <NesView key={i} row={r} size={EQUATION_SIZE} />) : <span className="alg-none">{tr('No solution')}</span>}
      </div>
      {rows && rows.length > maxRows ? <div className="alg-more">{tr('+{n} more', { n: rows.length - maxRows })}</div> : null}
      {notes[0] ? <div className="alg-note" title={notes.map((n) => tr(n)).join('\n')}>{tr(notes[0])}</div> : null}
    </div>
  );
}
