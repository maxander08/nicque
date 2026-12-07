// The faces of the Logic modules (Variables, If / Else, While, For) and the + / − buttons that add and remove their rows.
import type { ModuleDef, NodeInst } from '../core/types';
import { branchCount, branchName, condCount, varCount, variableName } from '../core/modules/logic';
import { branchItems, loopItems, varItems } from '../core/nest';
import { exprFace } from '../core/condexpr';
import { coerceVar, relationText, shortText, UNARY } from '../core/logic';
import { useStore } from '../state/store';
import { NesView } from '../nes/NesUI';
import { typeset } from '../nes/typeset';
import type { Row as NesRow } from '../nes/model';
import { nesFromEditor, nesRowOf } from '../core/varnes';
import { Stepper } from './EngineSteps';
import { tr } from '../i18n';
import './logic.css';

interface Row { nes?: NesRow; name?: string; text?: string; kind?: string; test?: string; left?: string; op?: string; right?: string; hit?: boolean; depth?: number }

/** The type sizes a NES value is tried at on a Variables row, largest first, and the width it may take beside the variable's name. */
const NES_SIZES = [12, 11, 10, 9, 8];
const NES_AVAIL = 82;
const ROW_H = 16;
/** A NES value on a row: the largest size at which it fits the room beside the name, and the height the row needs for it. */
function nesFit(row: NesRow): { size: number; h: number } {
  let pick = NES_SIZES[NES_SIZES.length - 1];
  for (const z of NES_SIZES) { if (typeset(row, z).box.w + 2 * Math.max(2, z * 0.12) <= NES_AVAIL) { pick = z; break; } }
  const b = typeset(row, pick).box;
  return { size: pick, h: Math.max(ROW_H, Math.ceil(b.a + b.d + 2 * Math.max(2, pick * 0.12))) };
}
const rowHeight = (r: Row) => (r.nes ? nesFit(r.nes).h : ROW_H);

const STATE_LABEL: Record<string, string> = { idle: 'Ready', running: 'Running', done: 'Done', stopped: 'Stopped', limit: 'Limit reached', error: 'Can’t run' };

/** Render relation labels at the current language, without translating user-supplied values. */
function testLine(r: Row): string {
  if (!r.op) return r.test ?? '';
  const left = r.left?.trim() || '…';
  const op = relationText(r.op, tr);
  return UNARY.has(r.op) ? `${left} ${op}` : `${left} ${op} ${r.right?.trim() || '…'}`;
}

/** The test a row holds before the module has run, worked out from its settings: an expression as typed, or left, relation and right. */
function settingTest(p: Record<string, unknown>, pre: string, sfx: string): Row {
  const op = String(p[`${pre}o${sfx}`] ?? 'expr');
  if (op === 'expr') return { test: exprFace(String(p[`${pre}e${sfx}`] ?? '')) || '…', hit: false };
  return { left: String(p[`${pre}a${sfx}`] ?? '') || '…', op, right: String(p[`${pre}b${sfx}`] ?? '') || '…', hit: false };
}

/** The rows a module shows before it has run, worked out from its settings. */
function settingRows(def: ModuleDef, p: Record<string, unknown>): Row[] {
  const rows: Row[] = [];
  if (def.type === 'logic-variables') {
    for (const it of varItems(p).slice(0, 12)) {
      // A Math (NES) variable is shown as mathematics, from what its editor holds, before the module has run.
      if (p[`vt${it.path}`] === 'nes') {
        const n = nesFromEditor(String(p[`vv${it.path}`] ?? ''), p[`vx${it.path}`]);
        const row = n ? nesRowOf(n) : undefined;
        rows.push({ name: variableName(p, it.path), text: row ? '' : '—', kind: row ? 'nes' : 'dim', depth: it.depth, ...(row ? { nes: row } : {}) });
        continue;
      }
      const raw = p[`vv${it.path}`] ?? '0';
      const value = coerceVar(raw, String(p[`vt${it.path}`] ?? 'auto')) ?? raw;
      rows.push({ name: variableName(p, it.path), text: shortText(value, 12), kind: typeof value === 'boolean' ? 'bool' : typeof value === 'string' ? 'text' : 'num', depth: it.depth });
    }
  } else if (def.type === 'logic-if') {
    for (const it of branchItems(p).slice(0, 12)) rows.push({ name: branchName(p, it.path), depth: it.depth, ...settingTest(p, 'b', it.path) });
  } else for (let k = 1; k <= Math.min(condCount(p), 8); k++) rows.push(settingTest(p, 'c', String(k)));
  return rows;
}

function Rows({ def, node, view, h }: { def: ModuleDef; node: NodeInst; view: Record<string, any>; h: number }) {
  const p = node.params;
  const total = def.type === 'logic-variables' ? varItems(p).length : branchItems(p).length;
  const hasElse = def.type === 'logic-if' && p.else !== false;
  const rows: Row[] = Array.isArray(view.rows) && view.rows.length ? view.rows : settingRows(def, p);
  const all = total + (hasElse ? 1 : 0);
  // How many rows fit: a row is 16 px, a NES value that is taller (a fraction, a matrix) takes the height it needs. When they do not all fit, the last
  // line is “+n more” and the rows before it are as many as fit above it.
  const budget = h - 66;
  const heights = rows.map(rowHeight);
  const sum = (k: number) => heights.slice(0, k).reduce((a, b) => a + b, 0);
  const fitsAll = rows.length >= total && sum(rows.length) + (hasElse ? ROW_H : 0) <= budget;
  let room = 0;
  while (room < rows.length && sum(room + 1) + ROW_H <= budget) room++;
  room = Math.max(1, room);
  const shown = rows.slice(0, fitsAll ? rows.length : room);
  const elseRow = hasElse && fitsAll;
  const hidden = all - shown.length - (elseRow ? 1 : 0);
  const variables = def.type === 'logic-variables' ? varItems(p) : [];
  const branches = def.type === 'logic-if' ? branchItems(p) : [];
  const indent = (r: Row) => (r.depth ? { paddingLeft: Math.min(r.depth, 4) * 8 } : undefined);
  return (
    <div className="lg-main lg-rows">
      {shown.map((r, i) => {
        // Runtime view rows can outlive a language change. Rebuild interface labels from the current settings so translated defaults
        // and branch names do not stay in the language that was active on the last engine tick.
        const name = def.type === 'logic-variables' ? variableName(p, variables[i]?.path ?? String(i + 1))
          : def.type === 'logic-if' ? branchName(p, branches[i]?.path ?? String(i + 1)) : r.name;
        return def.type === 'logic-variables' ? (
          <div className={`lg-row${r.nes ? ' has-nes' : ''}`} key={i} style={indent(r)}>
            <span className="lg-k" title={name}>{r.depth ? <i className="lg-nest" aria-hidden="true" /> : null}{name}</span>
            {r.kind === 'nes' && r.nes ? (
              // The value is the NES expression itself, typeset by the same pipeline as an Equation module: a fraction is a fraction, a matrix a matrix.
              <span className="lg-v nes" title={r.text || undefined} data-i18n-exempt="math"><NesView row={r.nes} size={nesFit(r.nes).size} /></span>
            ) : (
              <span className={`lg-v ${r.kind ?? ''}`} title={r.kind === 'bool' && (r.text === 'true' || r.text === 'false') ? tr(r.text) : r.text}>
                {r.kind === 'bool' && (r.text === 'true' || r.text === 'false') ? tr(r.text) : r.text}
              </span>
            )}
          </div>
        ) : (
          <div className={`lg-row ${r.hit ? 'hit' : ''}`} key={i} style={indent(r)}>
            <i className="lg-dot" aria-hidden="true" />
            {name !== undefined && <span className="lg-k" title={name}>{name}</span>}
            <span className="lg-v" title={testLine(r)}>{testLine(r)}</span>
          </div>
        );
      })}
      {elseRow && <div className={`lg-row ${view.none ? 'hit' : ''}`}><i className="lg-dot" aria-hidden="true" /><span className="lg-k">{tr('Else')}</span></div>}
      {hidden > 0 && <div className="lg-more">{tr('+{n} more', { n: hidden })}</div>}
    </div>
  );
}

function LoopFace({ def, view, params }: { def: ModuleDef; view: Record<string, any>; params: Record<string, unknown> }) {
  const state = String(view.state ?? 'idle');
  const isFor = def.type === 'logic-for';
  const iter = Number(view.iter) || 0;
  // For shows the value it is counting at; While shows how many times round it has gone, and its first condition underneath.
  const big = isFor ? (view.now !== undefined && view.now !== '' ? String(view.now) : '–') : tr('Loop {n}', { n: iter });
  const size = [...big].length > 12 ? 'n3' : [...big].length > 8 ? 'n2' : '';
  const rows: Row[] = Array.isArray(view.rows) ? view.rows : [];
  const extra = Math.max(0, (Number(view.count) || rows.length) - 1);
  const inside = view.nested !== undefined ? Number(view.nested) : loopItems(params).length;
  const sub = (isFor
    ? `${view.from ?? String(params.from ?? 1)} → ${view.to ?? String(params.to ?? 10)}`
    : rows.length ? `${shortText(testLine(rows[0]), 20)}${extra ? ` +${extra}` : ''}` : '') + (inside ? ` ↳${inside}` : '');
  return (
    <div className={`lg-main lg-loop ${state}`}>
      <div className="lg-state">{tr(STATE_LABEL[state] ?? 'Ready')}</div>
      <div className={`lg-big ${size}`} title={isFor ? tr('Loop {n}', { n: iter }) : undefined}>{big}</div>
      <div className="lg-sub" title={sub}>{sub || ' '}</div>
    </div>
  );
}

/** The + / − buttons of a module that holds a list: they change a count setting, and the pins follow. */
export function ListSteps({ node, def }: { node: NodeInst; def: ModuleDef }) {
  const set = (patch: Record<string, unknown>, key: string) => useStore.getState().setNodeParams(node.id, patch, key);
  const count = (key: string) => (def.type === 'logic-variables' ? varCount(node.params) : key === 'bn' ? branchCount(node.params) : condCount(node.params));
  return (
    <div className="lg-foot" data-interactive>
      {def.steppers?.map((s) => (
        <Stepper key={s.key} glyph={s.glyph} n={count(s.key)} min={s.min} max={Infinity} label={tr(s.label)} less={tr(s.less)} more={tr(s.more)} onChange={(n) => set({ [s.key]: n }, s.key)} />
      ))}
    </div>
  );
}

export function LogicFace({ node, def, view, h, ro, params }: { node: NodeInst; def: ModuleDef; view: Record<string, any>; h: number; ro: boolean; params: Record<string, unknown> }) {
  const loop = def.type === 'logic-while' || def.type === 'logic-for';
  return (
    <div className="lg">
      {loop ? <LoopFace def={def} view={view} params={params} /> : <Rows def={def} node={node} view={view} h={h} />}
      {def.steppers && (ro ? <div className="lg-foot" /> : <ListSteps node={node} def={def} />)}
    </div>
  );
}

/** A still picture of each Logic module for the library and the drag ghost. */
export function LogicPreview({ type }: { type: string }) {
  const row = (k: string, v: string, cls = '') => <div className="lg-row" key={k}><span className="lg-k">{k}</span><span className={`lg-v ${cls}`}>{v}</span></div>;
  const test = (k: string, t: string, hit: boolean) => <div className={`lg-row ${hit ? 'hit' : ''}`} key={k}><i className="lg-dot" /><span className="lg-k">{k}</span><span className="lg-v">{t}</span></div>;
  switch (type) {
    case 'logic-variables': return <div className="lg-main lg-rows">{row('count', '7', 'num')}{row('name', 'Ada', 'text')}{row('done', 'true', 'bool')}</div>;
    case 'logic-if': return <div className="lg-main lg-rows">{test(tr('If'), 'x > 30', true)}{test(tr('Else if {n}', { n: 2 }), 'x > 20', false)}<div className="lg-row"><i className="lg-dot" /><span className="lg-k">{tr('Else')}</span></div></div>;
    case 'logic-while': return <div className="lg-main lg-loop running"><div className="lg-state">{tr('Running')}</div><div className="lg-big">{tr('Loop {n}', { n: 3 })}</div><div className="lg-sub">x &lt; 5</div></div>;
    default: return <div className="lg-main lg-loop running"><div className="lg-state">{tr('Running')}</div><div className="lg-big">3</div><div className="lg-sub">1 → 10</div></div>;
  }
}
