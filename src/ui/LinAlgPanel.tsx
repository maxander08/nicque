// Inspector sections of the Linear Algebra Engine: the matrices and vectors (every entry is a NES editor, any size, any number of
// them) and the result of the chosen operation, drawn with the same NES typesetter (Mono glyphs, stretched matrix brackets).
import { useCallback, useRef } from 'react';
import type { NodeInst } from '../core/types';
import { laItems } from '../core/modules/engines';
import { defaultItem, itemName, MAX_CELLS, writeItem, type Item, type LaLine } from '../core/linalgop';
import { engine, useNodeVer } from '../runtime/session';
import { useStore } from '../state/store';
import { NesEditor, } from '../nes/editor';
import { NesEditorView, NesKeyboard, NesView } from '../nes/NesUI';
import type { Row } from '../nes/model';
import { tr } from '../i18n';
import { Stepper } from './EngineSteps';

function NesCell({ row, onChange, label }: { row: Row; onChange: (r: Row) => void; label: string }) {
  const ref = useRef<{ ed: NesEditor; sent: string } | null>(null);
  const key = JSON.stringify(row);
  if (!ref.current || (ref.current.sent !== key && JSON.stringify(ref.current.ed.state.root) !== key)) ref.current = { ed: new NesEditor(row), sent: key };
  const cb = useCallback((r: Row) => { if (ref.current) ref.current.sent = JSON.stringify(r); onChange(r); }, [onChange]);
  return <NesEditorView editor={ref.current.ed} size={14} label={label} onChange={cb} />;
}

function resize(it: Item, rows: number, cols: number): Item {
  const cells: Row[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) cells.push(r < it.rows && c < it.cols ? it.cells[r * it.cols + c] : []);
  return { ...it, rows, cols, cells };
}

export function LinAlgPanel({ node }: { node: NodeInst }) {
  useNodeVer(node.id);
  const items = laItems(node.params);
  const set = (next: Item[]) => {
    const patch: Record<string, unknown> = { mn: next.length };
    next.forEach((it, k) => { patch[`m${k + 1}`] = writeItem(it); });
    useStore.getState().setNodeParams(node.id, patch, 'mn');
  };
  const edit = (k: number, it: Item) => set(items.map((x, i) => (i === k ? it : x)));
  const taken = items.map((i) => i.name);
  const add = (vec: boolean) => {
    const name = itemName(items.length + 1, vec, taken);
    set([...items, vec ? { name, rows: 2, cols: 1, vec: true, cells: [[], []] } : { ...defaultItem(3), name, rows: 2, cols: 2, cells: ['1', '0', '0', '1'].map((s) => [{ t: 'num', v: s }]) }]);
  };
  return (
    <div className="la-panel">
      {items.map((it, k) => (
        <fieldset key={k} className="la-item">
          <legend className="sr">{it.name}</legend>
          <div className="la-head">
            <input className="la-name" type="text" value={it.name} maxLength={12} spellCheck={false} aria-label={tr('Name')} onChange={(e) => { const v = e.target.value.trim(); if (v && !taken.some((n, i) => n === v && i !== k)) edit(k, { ...it, name: v }); }} />
            <div className="la-dims">
              <Stepper glyph="↕" n={it.rows} min={1} max={Math.max(1, Math.floor(MAX_CELLS / it.cols))} label={tr('Rows')} less={tr('Remove a row')} more={tr('Add a row')} onChange={(n) => edit(k, resize(it, n, it.cols))} />
              {!it.vec && <Stepper glyph="↔" n={it.cols} min={1} max={Math.max(1, Math.floor(MAX_CELLS / it.rows))} label={tr('Columns')} less={tr('Remove a column')} more={tr('Add a column')} onChange={(n) => edit(k, resize(it, it.rows, n))} />}
            </div>
            <button type="button" className="btn sm danger" disabled={items.length <= 1} aria-label={tr('Remove {name}', { name: it.name })} title={tr('Remove {name}', { name: it.name })} onClick={() => set(items.filter((_, i) => i !== k))}>−</button>
          </div>
          <div className="la-grid" style={{ gridTemplateColumns: `repeat(${it.cols}, minmax(54px, 1fr))` }} role="group" aria-label={tr('Entries of {name}', { name: it.name })}>
            {it.cells.map((c, i) => <NesCell key={i} row={c} label={`${it.name} ${Math.floor(i / it.cols) + 1},${(i % it.cols) + 1}`} onChange={(r) => edit(k, { ...it, cells: it.cells.map((x, j) => (j === i ? r : x)) })} />)}
          </div>
        </fieldset>
      ))}
      <div className="btn-row">
        <button type="button" className="btn sm" onClick={() => add(false)}>{tr('Add a matrix')}</button>
        <button type="button" className="btn sm" onClick={() => add(true)}>{tr('Add a vector')}</button>
      </div>
      <NesKeyboard />
    </div>
  );
}

export function LinAlgResult({ node }: { node: NodeInst }) {
  useNodeVer(node.id);
  const rt = engine.nodes.get(node.id);
  const lines = ((rt?.viewData ?? {}) as { lines?: LaLine[] }).lines ?? [];
  if (!lines.length) return <p className="muted">{tr('Press Run to see the result.')}</p>;
  return (
    <div className="la-lines" aria-live="polite">
      {lines.map((l, i) => (
        <div key={i} className="la-line">
          {l.k && <span className="la-k">{tr(l.k)}</span>}
          {l.row ? <div className="la-v"><NesView row={l.row} size={15} /></div> : l.text ? <p className="la-t">{tr(l.text)}</p> : null}
        </div>
      ))}
    </div>
  );
}
