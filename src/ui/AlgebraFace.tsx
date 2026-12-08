// The face of the Algebra Engine. It is built like the Linear Algebra Engine's (EngineFace, then LaLines), so the two share one geometry:
//
//   • the expression and its result are written as one mathematical statement, “3/4 + x = 23/4”, centred in the node, with the result in the
//     Engines' result colour (LaLines, exactly as for “det(A) = 10”);
//   • what the operation does is named in the upper-right of the node header (NodeView: the same .meter-num slot the Linear Algebra Engine uses
//     for “det”), never inside the content area;
//   • when the result is not one value that can be joined to the expression with a relation (equations and their solutions, several results,
//     a system), the expression lines are set above the result lines, all at one size (fitLines), as the Calculus Engine stacks its lines.
//
// Everything is typeset by NES from the structure of the expression and of the result (fractions stay fractions); nothing here reads text.
import { useMemo } from 'react';
import { NesView } from '../nes/NesUI';
import { liveRows } from '../nes/store';
import { toPlain } from '../nes/convert';
import { id, op, type Row } from '../nes/model';
import type { LaShow } from '../core/linalgshow';
import type { Params } from '../core/types';
import { REF_KEY } from '../core/globals';
import { tr } from '../i18n';
import { algInputs, algOp } from '../core/modules/algebra';
import { EngineFace } from './EngineFace';
import { ENGINE_GEOM, ENGINE_LINE_GAP, fitLines } from './EngineMath';
import { LaLines } from './LaFace';
import './algebra.css';

/** Side padding of the expression pane. The Engines' 28 px gutters keep a button column clear; this face has no buttons. */
const SIDE = 4;
/** Height of the note line under the expression (kept free only while there is a note or a “+n more”). */
const NOTE_H = 16;
/** Height kept for the “No solution” line under the expression. */
const NONE_H = 18;

/** The expression the module is set to, as NES rows: the first expression (with the second after a comma when the operation takes one). */
function exprRows(params: Params, needsSecond: boolean): Row[] {
  const rows = liveRows(String(params.expr ?? ''), params.exprNes).rows;
  if (!needsSecond || !rows.length) return rows;
  const second = liveRows(String(params.expr2 ?? ''), params.expr2Nes).rows[0];
  return second?.length ? [[...rows[0], op(','), ...second], ...rows.slice(1)] : rows;
}

/** Where the face has to fit: the node's content region (the shared engine chrome), without a button gutter. */
export function algebraBox(width: number, height: number | undefined, note: boolean): { availW: number; availH: number | undefined } {
  const { CHROME_W, CHROME_H, AIR } = ENGINE_GEOM;
  return {
    availW: width - CHROME_W - 2 * SIDE,
    availH: height === undefined ? undefined : Math.max(40, height - CHROME_H - AIR - (note ? NOTE_H : 0)),
  };
}

export function AlgebraFace({ view, params, width, height, rows: maxRows = 3 }: {
  view: Record<string, unknown>; params: Params; width: number; height?: number; rows?: number;
}) {
  const def = algOp(params);
  const results = Array.isArray(view.rows) ? (view.rows as Row[]) : null;
  const notes = Array.isArray(view.notes) ? (view.notes as string[]) : [];
  const approx = !!view.approx;
  const second = def.needs.includes('expr2');
  const exprs = useMemo(() => exprRows(params, second), [params.expr, params.exprNes, params.expr2, params.expr2Nes, second]);
  // When the expression uses a variable that has an input pin (or a referenced variable), a value may have replaced it, so the arrow
  // (“becomes”) is used instead of “=”: “3/4 + x → 23/4” is true with x = 5, “3/4 + x = 23/4” is not.
  const refs = params[REF_KEY];
  const text = exprs.map((r) => toPlain(r)).join('\n');
  const usesInput = algInputs(params).some((n) => new RegExp(`(^|[^A-Za-z0-9_])${n.replace(/[^A-Za-z0-9_]/g, '\\$&')}($|[^A-Za-z0-9_])`).test(text));
  const bound = usesInput || (typeof refs === 'object' && refs !== null && Object.keys(refs).length > 0);
  const rel = approx ? '≈' : bound ? '→' : '=';
  // A solution set is never “equal to” the equation, and several lines are several statements: only a single value is joined by a relation.
  const joined = def.cat !== 'solve' && exprs.length <= 1 && (results === null || results.length === 1);
  const shown = results ? results.slice(0, maxRows) : [];
  const hidden = results ? results.length - shown.length : 0;
  const note = notes[0] ? tr(notes[0]) : '';
  const box = algebraBox(width, height, !!note || hidden > 0);

  const content = joined
    // One statement, as on the Linear Algebra face; unresolved (“= ?”) until the first run.
    ? <LaLines show={{ lhs: exprs[0] ?? [id('?')], rhs: results ? results[0] : [id('?')], join: true } as LaShow} avail={box.availW} availH={box.availH} dim={results === null} rel={rel} />
    : <AlgebraStack exprs={exprs.slice(0, 2)} results={shown} none={results !== null && !results.length && !note} availW={box.availW} availH={box.availH} />;

  return (
    <EngineFace ctl={false} className="alg-face" exprClassName="alg-body" expr={
      <>
        <div className="alg-main" data-i18n-exempt="math">{content}</div>
        {(note || hidden > 0) && (
          <div className="alg-note" title={notes.map((n) => tr(n)).join('\n')}>
            {hidden > 0 ? tr('+{n} more', { n: hidden }) : note}
          </div>
        )}
      </>
    } />
  );
}

/** The expression lines above the result lines, at one size: the largest at which they all fit (fitLines), each line centred.
 *  When they cannot all fit, the extra expression lines go first, then the expression itself: the results are what the node is for. */
function AlgebraStack({ exprs, results, none, availW, availH }: { exprs: Row[]; results: Row[]; none: boolean; availW: number; availH: number | undefined }) {
  const room = availH === undefined ? undefined : availH - (none ? NONE_H : 0);
  const pick = useMemo(() => {
    const tries: { e: Row[]; fit: ReturnType<typeof fitLines> }[] = [];
    for (const e of [exprs, exprs.slice(0, 1), [] as Row[]]) {
      const all = [...e, ...results];
      if (!all.length) continue;
      const fit = fitLines(all, availW, room);
      tries.push({ e, fit });
      if (fit.shown === all.length) return { e, fit };
    }
    return tries[tries.length - 1] ?? { e: exprs, fit: { size: 12, shown: 0 } };
  }, [exprs, results, availW, room]);
  const lines = [...pick.e, ...results].slice(0, Math.max(pick.fit.shown, 1));
  return (
    <div className="alg-stack" style={{ gap: ENGINE_LINE_GAP }}>
      {lines.map((r, i) => (
        <div key={i} className={`calc-line ${i >= pick.e.length ? 'eng-res' : 'la-lhs'}`}>
          <NesView row={r} size={pick.fit.size} />
        </div>
      ))}
      {none && <span className="alg-none">{tr('No solution')}</span>}
    </div>
  );
}
