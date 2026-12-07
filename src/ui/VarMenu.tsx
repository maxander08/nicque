// The list that offers a variable while a name is typed: shared by every editor that takes variables (the plain fields and the NES editor).
// It only draws the list, attached to the editor's box (see anchor.ts); each editor decides when it opens and what choosing does.
import { useMemo } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/store';
import { variableNames } from '../core/nest';
import { shortText } from '../core/logic';
import { isVarName } from '../core/globals';
import { tr } from '../i18n';
import { MENU_MAX, useAnchored } from './anchor';
import './varassist.css';

/** A variable that can be offered: its full name, and a short look at its starting value. */
export interface VarEntry { name: string; hint: string }
/** One row of the list: a variable to reference, or “keep the name as text”. */
export interface MenuItem { key: string; kind: 'var' | 'keep'; name: string; hint: string }

/** Every variable defined in the program, in the order of the Variables modules. */
export function useVarEntries(): VarEntry[] {
  const graph = useStore((s) => s.project.graph);
  return useMemo(() => {
    const out: VarEntry[] = [], seen = new Set<string>();
    for (const n of Object.values(graph.nodes)) {
      if (n.type !== 'logic-variables') continue;
      for (const v of variableNames(n.params)) {
        if (seen.has(v.full) || !isVarName(v.full)) continue;
        seen.add(v.full);
        out.push({ name: v.full, hint: shortText(n.params[`vv${v.path}`] ?? '0', 14) });
      }
    }
    return out;
  }, [graph]);
}

/**
 * The rows to offer for the identifier being typed: the variables that start with it (the exact match first), without the ones the setting already
 * references, and, when the identifier is exactly a variable's name, a row to keep it as ordinary text. Empty when there is nothing to offer.
 */
export function suggestionsFor(word: string, entries: readonly VarEntry[], referenced: readonly string[] = [], limit = 8): MenuItem[] {
  if (!word) return [];
  const w = word.toLowerCase();
  const hits = entries.filter((e) => e.name.toLowerCase().startsWith(w) && !(e.name === word && referenced.includes(word)) && !(referenced.includes(e.name) && e.name !== word));
  const exact = hits.filter((e) => e.name === word);
  const rest = hits.filter((e) => e.name !== word);
  const rows: MenuItem[] = [...exact, ...rest].slice(0, limit).map((e) => ({ key: e.name, kind: 'var', name: e.name, hint: e.hint }));
  if (exact.length) rows.push({ key: '\u0000keep', kind: 'keep', name: word, hint: '' });
  return rows;
}

/** Row height used to estimate how tall the list will be before it is measured. */
const ROW = 34;

export function VarMenu({ anchor, items, active, onActive, onPick, id }: { anchor: Element | null; items: MenuItem[]; active: number; onActive: (i: number) => void; onPick: (item: MenuItem) => void; id: string }) {
  const wanted = Math.min(MENU_MAX, items.length * ROW + 40);
  const at = useAnchored(anchor, items.length > 0, wanted);
  if (!at || !items.length) return null;
  const p = at.placement;
  const style: React.CSSProperties = {
    left: p.left, width: p.width, maxHeight: p.maxHeight,
    ...(p.side === 'below' ? { top: p.edge } : { bottom: p.edge }),
    ...(at.hidden ? { visibility: 'hidden', pointerEvents: 'none' } : {}),
  };
  return createPortal(
    <div className={`va-menu va-${p.side}`} style={style} onMouseDown={(e) => e.preventDefault()} onPointerDown={(e) => e.preventDefault()} data-var-menu>
      <ul id={id} className="va-list" role="listbox" aria-label={tr('Variables')}>
        {items.map((it, i) => (
          <li key={it.key} id={`${id}-${i}`} role="option" aria-selected={i === active} className={`${i === active ? 'on ' : ''}${it.kind === 'keep' ? 'va-keep' : ''}`}
            onMouseEnter={() => onActive(i)} onClick={() => onPick(it)}>
            {it.kind === 'var'
              ? <><span className="va-name">{it.name}</span><span className="va-hint">{tr('variable')} · {it.hint}</span></>
              : <><span className="va-name">{tr('Keep “{name}” as text', { name: it.name })}</span><span className="va-hint">{tr('not a variable')}</span></>}
          </li>
        ))}
      </ul>
      <div className="va-help" aria-hidden="true">{tr('Enter: use the variable · Esc: keep as text')}</div>
    </div>,
    document.body,
  );
}
