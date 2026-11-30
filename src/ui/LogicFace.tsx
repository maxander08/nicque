// The faces of the Logic modules (Variables, If / Else, While, For) and the + / − buttons that add and remove their rows.
import type { ModuleDef, NodeInst } from '../core/types';
import { branchCount, condCount, varCount, variableName } from '../core/modules/logic';
import { coerceVar, relationText, shortText, UNARY } from '../core/logic';
import { useStore } from '../state/store';
import { Stepper } from './EngineSteps';
import { tr } from '../i18n';
import './logic.css';

interface Row { name?: string; text?: string; kind?: string; test?: string; left?: string; op?: string; right?: string; hit?: boolean }

const STATE_LABEL: Record<string, string> = { idle: 'Ready', running: 'Running', done: 'Done', stopped: 'Stopped', limit: 'Limit reached', error: 'Can’t run' };
const own = (p: Record<string, unknown>, k: string, d: string) => (typeof p[k] === 'string' && (p[k] as string).trim() ? (p[k] as string).trim() : d);
const branchName = (p: Record<string, unknown>, k: number) => own(p, `bl${k}`, k === 1 ? tr('If') : p.mode === 'all' ? tr('If {n}', { n: k }) : tr('Else if {n}', { n: k }));

/** Render relation labels at the current language, without translating user-supplied values. */
function testLine(r: Row): string {
  if (!r.op) return r.test ?? '';
  const left = r.left?.trim() || '…';
  const op = relationText(r.op, tr);
  return UNARY.has(r.op) ? `${left} ${op}` : `${left} ${op} ${r.right?.trim() || '…'}`;
}

/** The rows a module shows before it has run, worked out from its settings. */
function settingRows(def: ModuleDef, p: Record<string, unknown>, n: number): Row[] {
  const rows: Row[] = [];
  for (let k = 1; k <= Math.min(n, 8); k++) {
    if (def.type === 'logic-variables') {
      const raw = p[`vv${k}`] ?? '0';
      const value = coerceVar(raw, String(p[`vt${k}`] ?? 'auto')) ?? raw;
      rows.push({ name: variableName(p, k), text: shortText(value, 12), kind: typeof value === 'boolean' ? 'bool' : typeof value === 'string' ? 'text' : 'num' });
    } else if (def.type === 'logic-if') {
      rows.push({ name: branchName(p, k), left: String(p[`ba${k}`] ?? '') || '…', op: String(p[`bo${k}`] ?? 'gt'), right: String(p[`bb${k}`] ?? '') || '…', hit: false });
    } else rows.push({ left: String(p[`ca${k}`] ?? '') || '…', op: String(p[`co${k}`] ?? 'gt'), right: String(p[`cb${k}`] ?? '') || '…', hit: false });
  }
  return rows;
}

function Rows({ def, node, view, h }: { def: ModuleDef; node: NodeInst; view: Record<string, any>; h: number }) {
  const p = node.params;
  const total = def.type === 'logic-variables' ? varCount(p) : def.type === 'logic-if' ? branchCount(p) : condCount(p);
  const hasElse = def.type === 'logic-if' && p.else !== false;
  const rows: Row[] = Array.isArray(view.rows) && view.rows.length ? view.rows : settingRows(def, p, total);
  const all = total + (hasElse ? 1 : 0);
  const cap = Math.max(1, Math.floor((h - 66) / 16));
  const room = all > cap ? cap - 1 : cap;
  const shown = rows.slice(0, hasElse && all <= cap ? total : room);
  const elseRow = hasElse && all <= cap;
  const hidden = all - shown.length - (elseRow ? 1 : 0);
  return (
    <div className="lg-main lg-rows">
      {shown.map((r, i) => def.type === 'logic-variables' ? (
        <div className="lg-row" key={i}>
          <span className="lg-k" title={variableName(p, i + 1)}>{variableName(p, i + 1)}</span>
          <span className={`lg-v ${r.kind ?? ''}`} title={r.kind === 'bool' && (r.text === 'true' || r.text === 'false') ? tr(r.text) : r.text}>
            {r.kind === 'bool' && (r.text === 'true' || r.text === 'false') ? tr(r.text) : r.text}
          </span>
        </div>
      ) : (
        <div className={`lg-row ${r.hit ? 'hit' : ''}`} key={i}>
          <i className="lg-dot" aria-hidden="true" />
          {r.name !== undefined && (() => { const name = def.type === 'logic-if' ? branchName(p, i + 1) : r.name!; return <span className="lg-k" title={name}>{name}</span>; })()}
          <span className="lg-v" title={testLine(r)}>{testLine(r)}</span>
        </div>
      ))}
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
  const sub = isFor
    ? `${view.from ?? String(params.from ?? 1)} → ${view.to ?? String(params.to ?? 10)}`
    : rows.length ? `${shortText(testLine(rows[0]), 20)}${extra ? ` +${extra}` : ''}` : '';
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
