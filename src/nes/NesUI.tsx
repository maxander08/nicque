// NES user interface: the expression view, the structured editor, the keyboard and the list-of-expressions field.
// All glyphs come from the typesetter (Mono font + geometry); this file only turns its boxes into SVG.
import { memo, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import './nes.css';
import { tr } from '../i18n';
import { useStore } from '../state/store';
import { NesEditor, placeCaret, referenceVariable, wordBeforeCaret, type EditorOptions } from './editor';
import { VarMenu, suggestionsFor, useVarEntries, type MenuItem } from '../ui/VarMenu';
import { normalizeTime } from './timeunits';
import { MATH_FONT_FAMILY, typeset, type Box, type PathStep, type Stop } from './typeset';
import { SYM_ARROWS, SYM_LOGIC, SYM_MARKS, SYM_RELATIONS, SYM_SETS } from './symbols';
import { big, cases, cst, deriv, frac, fn, group, id, lim, matrix, num, op, over, pow, root, sub, unit, type Row } from './model';
import { Button, Pressable } from '../ui/glass/kit';

void MATH_FONT_FAMILY;

/** A spoken, translated label for structured math; the equation itself remains unchanged on screen. */
function spokenRowText(row: Row): string {
  return row.map((n) => {
    switch (n.t) {
      case 'frac': return tr('({numerator}) over ({denominator})', { numerator: spokenRowText(n.s?.n ?? []), denominator: spokenRowText(n.s?.d ?? []) });
      case 'pow': return tr('{base} to the power {exponent}', { base: spokenRowText(n.s?.b ?? []), exponent: spokenRowText(n.s?.e ?? []) });
      case 'sub': return tr('{base} sub {index}', { base: spokenRowText(n.s?.b ?? []), index: spokenRowText(n.s?.i ?? []) });
      case 'root': return n.s?.n
        ? tr('root {index} of {value}', { index: spokenRowText(n.s.n), value: spokenRowText(n.s.x ?? []) })
        : tr('square root of {value}', { value: spokenRowText(n.s?.x ?? []) });
      case 'over': return tr(n.v === 'vec' ? 'vector {value}' : 'bar {value}', { value: spokenRowText(n.s?.x ?? []) });
      case 'group': return `(${spokenRowText(n.s?.x ?? [])})`;
      case 'matrix': return tr('{rows} by {columns} matrix', { rows: Number(n.a?.r), columns: Number(n.a?.c) });
      case 'big': {
        const values = { expression: spokenRowText(n.s?.x ?? []), lower: spokenRowText(n.s?.lo ?? []), upper: spokenRowText(n.s?.hi ?? []) };
        const phrases: Record<string, string> = {
          sum: 'sum of {expression} from {lower} to {upper}', prod: 'product of {expression} from {lower} to {upper}',
          int: 'integral of {expression} from {lower} to {upper}', iint: 'double integral of {expression} from {lower} to {upper}',
          iiint: 'triple integral of {expression} from {lower} to {upper}', oint: 'contour integral of {expression} from {lower} to {upper}',
        };
        const phrase = phrases[n.v ?? ''];
        return phrase ? tr(phrase, values) : n.v ?? 'operator';
      }
      case 'lim': return tr('limit of {expression} as {variable} approaches {value}', { expression: spokenRowText(n.s?.x ?? []), variable: spokenRowText(n.s?.v ?? []), value: spokenRowText(n.s?.to ?? []) });
      case 'deriv': return tr('{kind} of {expression} with respect to {variable}', {
        kind: tr(n.v === '∂' ? 'Partial derivative' : 'Derivative'), expression: spokenRowText(n.s?.f ?? []), variable: spokenRowText(n.s?.x ?? []),
      });
      case 'cases': return tr('piecewise expression with {count} cases', { count: Number(n.a?.n) || 0 });
      default: return n.v ?? n.t;
    }
  }).join(' ');
}

function Items({ box }: { box: Box }) {
  return (
    <>
      {box.items.map((it, k) => it.k === 't'
        ? <text key={k} className={`nes-t${it.b ? ' nes-b' : ''}${it.u ? ' nes-u' : ''}${it.r ? ' nes-r' : ''}`} x={it.x} y={it.y} fontSize={it.z} xmlSpace="preserve">{it.s}</text>
        : it.k === 'p'
          ? <path key={k} d={it.d} strokeWidth={it.w} />
          : <rect key={k} className="nes-ph" x={it.x} y={it.y} width={it.w} height={it.h} />)}
    </>
  );
}

/** A static, typeset expression. */
export const NesView = memo(function NesView({ row, size = 14, label, className }: { row: Row; size?: number; label?: string; className?: string }) {
  useStore((s) => s.settings.language); // refresh the accessible description after a language switch
  const ts = useMemo(() => typeset(row, size), [row, size]);
  const pad = Math.max(2, size * 0.12);
  const { box } = ts;
  const W = box.w + 2 * pad, H = box.a + box.d + 2 * pad;
  return (
    <svg className={`nes${className ? ` ${className}` : ''}`} width={W} height={H} viewBox={`${-pad} ${-box.a - pad} ${W} ${H}`} role="img" aria-label={label ?? spokenRowText(row)} data-missing={ts.missing.join('') || undefined}>
      <Items box={box} />
    </svg>
  );
});

/** An equation drawn as ONE svg: what is worked out (`lhs`) and what it gives (`rhs`, drawn in the result colour, normally starting with its own “=”).
 *  Both halves share one baseline, one maths axis and one pixel grid, so the “=” sits exactly on the axis of a matrix or fraction beside it and the
 *  gap on both of its sides is the typesetter's own relation spacing. (Two separate svgs get snapped to the pixel grid independently, which
 *  put the result up to a pixel lower than the operation.) Used by the Linear Algebra and Calculus Engines, so their results always match. */
export const NesPair = memo(function NesPair({ lhs, rhs, size = 14, className, lhsClass, rhsClass }: { lhs: Row; rhs: Row; size?: number; className?: string; lhsClass?: string; rhsClass?: string }) {
  useStore((s) => s.settings.language);
  const a = useMemo(() => typeset(lhs, size), [lhs, size]);
  const b = useMemo(() => typeset(rhs, size), [rhs, size]);
  const pad = Math.max(2, size * 0.12);
  const asc = Math.max(a.box.a, b.box.a), desc = Math.max(a.box.d, b.box.d);
  const W = a.box.w + b.box.w + 2 * pad, H = asc + desc + 2 * pad;
  return (
    <svg className={`nes${className ? ` ${className}` : ''}`} width={W} height={H} viewBox={`${-pad} ${-asc - pad} ${W} ${H}`} role="img"
      aria-label={`${spokenRowText(lhs)} ${spokenRowText(rhs)}`} data-missing={[...a.missing, ...b.missing].join('') || undefined}>
      <g className={lhsClass}><Items box={a.box} /></g>
      <g className={rhsClass} transform={`translate(${a.box.w} 0)`}><Items box={b.box} /></g>
    </svg>
  );
});

// ---- the active editor (the keyboard types into it) ----------------------------------------------------------------------------------
interface Active { editor: NesEditor; focus: () => void }
let active: Active | null = null;
const activeSubs = new Set<() => void>();
const setActive = (a: Active | null) => { active = a; activeSubs.forEach((f) => f()); };
const useActive = () => useSyncExternalStore((f) => { activeSubs.add(f); return () => { activeSubs.delete(f); }; }, () => active);

const samePath = (a: PathStep[], b: PathStep[]) => a.length === b.length && a.every((s, i) => s.i === b[i].i && s.slot === b[i].slot);
const findStop = (stops: Stop[], path: PathStep[], index: number) => stops.find((s) => s.index === index && samePath(s.path, path));

/** The structured editor for one expression. */
export function NesEditorView({ editor, size = 18, label, onChange, invalid, vars = false }: { editor: NesEditor; size?: number; label: string; onChange?: (row: Row) => void; invalid?: boolean; /** Offer the program's variables while a name is typed (a setting that takes variables). */ vars?: boolean }) {
  useStore((s) => s.settings.language);
  const state = useSyncExternalStore(editor.subscribe, editor.getState);
  const ts = useMemo(() => typeset(state.root, size, { edit: true }), [state.root, size]);
  const ref = useRef<HTMLDivElement>(null);
  const [focused, setFocused] = useState(false);
  const last = useRef(state.root);
  useEffect(() => { if (state.root !== last.current) { last.current = state.root; onChange?.(state.root); } }, [state.root, onChange]);
  const { box, } = ts;
  const pad = 4;
  const W = Math.max(box.w + 2 * pad, 24), H = box.a + box.d + 2 * pad;
  const caret = findStop(box.stops, state.caret.path, state.caret.index);
  const anchor = state.anchor !== null ? findStop(box.stops, state.caret.path, state.anchor) : undefined;

  const pick = (e: React.PointerEvent<SVGSVGElement>, extend: boolean) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W - pad, y = ((e.clientY - r.top) / r.height) * H - box.a - pad;
    let best: Stop | null = null, bs = Infinity;
    for (const s of box.stops) {
      const dy = y < s.y0 ? s.y0 - y : y > s.y1 ? y - s.y1 : 0;
      const sc = (x - s.x) ** 2 + (dy * 3) ** 2 - s.path.length * 0.01;
      if (sc < bs) { bs = sc; best = s; }
    }
    if (best) { const b = best; editor.apply((s) => placeCaret(s, b.path, b.index, extend)); }
  };
  // ---- variables: typing a name that matches a variable offers it. Accepting makes that name one reference node (the variable); dismissing keeps the letters
  // as the ordinary symbols they are.
  const entries = useVarEntries();
  const menuId = `nesvar-${useId().replace(/:/g, '')}`;
  const [armed, setArmed] = useState(false);
  const [act, setAct] = useState(0);
  const armRoot = useRef(state.root);
  const turnedDown = useRef('');
  // The list is offered after typing (the expression changed while the editor has the focus), not whenever the caret rests behind a word.
  useEffect(() => { if (state.root !== armRoot.current) { armRoot.current = state.root; setArmed(true); } else setArmed(false); }, [state.root, state.caret]);
  const word = useMemo(() => (vars && focused && armed ? wordBeforeCaret({ root: state.root, caret: state.caret, anchor: state.anchor }) : null), [vars, focused, armed, state.root, state.caret, state.anchor]);
  const sig = word ? `${JSON.stringify(state.caret.path)}:${word.start}:${word.word}` : '';
  const items = useMemo<MenuItem[]>(() => (word && sig !== turnedDown.current ? suggestionsFor(word.word, entries) : []), [word, sig, entries]);
  useEffect(() => setAct(0), [sig]);
  const choosing = (it: MenuItem | undefined) => {
    if (!it || !word) return;
    if (it.kind === 'keep') { turnedDown.current = sig; setArmed(false); return; }
    const w = word;
    editor.apply((s) => referenceVariable(s, w.start, w.end, it.name));
  };
  const menuKey = (e: React.KeyboardEvent): boolean => {
    if (!items.length || e.nativeEvent.isComposing) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { setAct((a) => (a + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length); return true; }
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) { choosing(items[act]); return true; }
    if (e.key === 'Escape') { turnedDown.current = sig; setArmed(false); return true; }
    return false;
  };
  const self = useMemo<Active>(() => ({ editor, focus: () => ref.current?.focus() }), [editor]);
  useEffect(() => { if (focused) setActive(self); }, [focused, self]);
  return (
    <div ref={ref} className={`nes-ed${invalid ? ' bad' : ''}`} tabIndex={0} role={items.length ? 'combobox' : 'textbox'} aria-multiline="false" aria-label={`${label}: ${spokenRowText(state.root) || tr('empty')}`} data-nes-editor
      {...(items.length ? { 'aria-expanded': true, 'aria-controls': menuId, 'aria-activedescendant': `${menuId}-${act}`, 'aria-autocomplete': 'list' as const } : {})}
      onFocus={() => { setFocused(true); setActive(self); }} onBlur={() => setFocused(false)}
      onKeyDown={(e) => { if (menuKey(e)) { e.preventDefault(); e.stopPropagation(); } else if (editor.key(e)) { e.preventDefault(); e.stopPropagation(); } else e.stopPropagation(); }}>
      <svg className="nes" width={W} height={H} viewBox={`${-pad} ${-box.a - pad} ${W} ${H}`} onPointerDown={(e) => { ref.current?.focus(); pick(e, e.shiftKey); }} aria-hidden="true" style={{ touchAction: 'none' }}>
        {anchor && caret && <rect className="nes-sel" x={Math.min(anchor.x, caret.x)} y={caret.y0} width={Math.abs(anchor.x - caret.x)} height={caret.y1 - caret.y0} />}
        <Items box={box} />
        {caret && focused && <line className="nes-caret" x1={caret.x} x2={caret.x} y1={caret.y0} y2={caret.y1} />}
      </svg>
      {items.length > 0 && <VarMenu anchor={ref.current} items={items} active={act} id={menuId} onActive={setAct} onPick={choosing} />}
    </div>
  );
}

// ---- keyboard ---------------------------------------------------------------------------------------------------------------------
const X = (): Row => [id('x')];
const KEY_FACES: Record<string, Row> = {
  frac: [frac([], [])], pow: [pow(X(), [])], square: [pow(X(), [num('2')])], sub: [sub(X(), [])],
  bar: [over('bar', [id('x')])], vec: [over('vec', [id('v')])], sqrt: [root([])], nroot: [root([], [])], paren: [group([])], bracket: [group([], '[', ']')], brace: [group([], '{', '}')], abs: [group([], '|', '|')], norm: [group([], '‖', '‖')],
  sum: [big('sum')], prod: [big('prod')], int: [big('int')], iint: [big('iint')], iiint: [big('iiint')], oint: [big('oint')], lim: [lim([id('x')], [num('0')], [])],
  deriv: [deriv('d', [id('f')], [id('x')])], partial: [deriv('∂', [id('f')], [id('x')])],
  matrix2: [matrix(2, 2)], matrix3: [matrix(3, 3)], vector2: [matrix(2, 1)], vector3: [matrix(3, 1)], det2: [matrix(2, 2, undefined, '|')], cases2: [cases(2)],
};
const faceOf = (token: string): Row => {
  if (KEY_FACES[token]) return KEY_FACES[token];
  const [kind, ...rest] = token.split(':'), v = rest.join(':');
  if (kind === 'fn') return [fn(v)];
  if (kind === 'const') return [cst(v)];
  if (kind === 'op') return [op(v)];
  if (kind === 'id') return [id(v)];
  if (kind === 'unit') return [op('+'), unit(v)];
  if (kind === 'char') return /\d/.test(v) ? [num(v)] : [op(v)];
  return /^\d$/.test(token) ? [num(token)] : /^\.$/.test(token) ? [op('.')] : [id(token)];
};
const GREEK_L = 'αβγδεζηθικλμνξορστυφχψω'.split('').map((g) => `id:${g}`);
const GREEK_U = 'ΓΔΘΛΞΠΣΦΨΩ'.split('').map((g) => `id:${g}`);
/** A keyboard section. `cols` is the number of key columns of its grid (default 4: one column per operator of the number pad, so the cells keep
 *  their width from one section to the next); `pad` is how many leading keys form a primary group (the number pad), the rest being drawn as a
 *  second group under it on the same grid. Sections whose keys are single glyphs use the dense variants, chosen so the last row is complete. */
interface Tab { id: string; label: string; keys: string[]; cols?: number; pad?: number }
const DEFAULT_COLS = 4;
export const KEY_TABS: Tab[] = [
  { id: 'arith', label: 'Arithmetic', pad: 16, keys: ['7', '8', '9', 'op:÷', '4', '5', '6', 'op:×', '1', '2', '3', 'op:−', '0', 'char:.', 'op:,', 'op:+', 'op:·', 'op:±', 'op:!', 'op:%', 'paren', 'const:π', 'const:e', 'const:∞'] },
  { id: 'rel', label: 'Relations', cols: 5, keys: ['op:=', 'op:≠', 'op:<', 'op:>', 'op:≤', 'op:≥', 'op:≈', 'op:→', 'op:⇒', 'op:∈', 'op:∉', 'op:⊂', 'op:⊆', 'op:∪', 'op:∩', ...SYM_RELATIONS.map((x) => `op:${x.ch}`)] },
  { id: 'arrows', label: 'Arrows', cols: 3, keys: SYM_ARROWS.map((x) => `op:${x.ch}`) },
  { id: 'logic', label: 'Logic and sets', cols: 5, keys: SYM_LOGIC.map((x) => `op:${x.ch}`) },
  { id: 'frac', label: 'Fractions and powers', keys: ['frac', 'pow', 'square', 'sub'] },
  { id: 'root', label: 'Roots and delimiters', keys: ['sqrt', 'nroot', 'paren', 'bracket', 'brace', 'abs', 'norm'] },
  { id: 'sum', label: 'Sums and products', keys: ['sum', 'prod'] },
  { id: 'int', label: 'Integrals and limits', cols: 5, keys: ['int', 'iint', 'iiint', 'oint', 'lim'] },
  { id: 'der', label: 'Derivatives', keys: ['deriv', 'partial'] },
  { id: 'fn', label: 'Functions', keys: ['sin', 'cos', 'tan', 'sec', 'csc', 'cot', 'asin', 'acos', 'atan', 'sinh', 'cosh', 'tanh', 'ln', 'log', 'exp', 'min', 'max', 'floor', 'ceil', 'sign'].map((f) => `fn:${f}`) },
  { id: 'greek', label: 'Greek letters', cols: 6, pad: GREEK_L.length, keys: [...GREEK_L, ...GREEK_U] },
  { id: 'acc', label: 'Bars and arrows', keys: ['bar', 'vec'] },
  { id: 'sym', label: 'Math symbols', cols: 5, keys: [...SYM_MARKS.map((x) => `op:${x.ch}`), ...SYM_SETS.map((x) => `id:${x.ch}`)] },
  { id: 'mat', label: 'Matrices and vectors', cols: 3, keys: ['matrix2', 'matrix3', 'vector2', 'vector3', 'det2', 'cases2'] },
];
/** The editor options of a time field: letters that spell a unit of time become unit symbols, and the space bar is not needed. */
export const TIME_EDITOR: EditorOptions = { normalize: normalizeTime, unitLetters: true };
/** The keyboard section of the Time editor: the number pad with a key for each commonly used unit of time (+d, +hr, +min, +s, +ms …). A key adds the unit symbol after the amount before the caret. */
export const TIME_TAB: Tab = {
  id: 'time', label: 'Time', pad: 16,
  keys: ['7', '8', '9', 'unit:d', '4', '5', '6', 'unit:hr', '1', '2', '3', 'unit:min', '0', 'char:.', 'op::', 'unit:s', 'unit:ms', 'unit:wk', 'unit:yr', 'unit:µs'],
};
const KEY_NAMES: Record<string, string> = {
  bar: 'Overbar', vec: 'Vector arrow',
  frac: 'Fraction', pow: 'Power', square: 'Square', sub: 'Subscript', sqrt: 'Square root', nroot: 'Root with an index', paren: 'Parentheses', bracket: 'Brackets', brace: 'Braces', abs: 'Absolute value', norm: 'Norm',
  sum: 'Summation', prod: 'Product', int: 'Integral', iint: 'Double integral', iiint: 'Triple integral', oint: 'Contour integral', lim: 'Limit', deriv: 'Derivative', partial: 'Partial derivative',
  'unit:d': 'Add days', 'unit:hr': 'Add hours', 'unit:min': 'Add minutes', 'unit:s': 'Add seconds', 'unit:ms': 'Add milliseconds', 'unit:wk': 'Add weeks', 'unit:yr': 'Add years', 'unit:µs': 'Add microseconds', 'op::': 'Colon (for 1:30:00)',
  matrix2: 'Matrix 2×2', matrix3: 'Matrix 3×3', vector2: 'Vector of 2', vector3: 'Vector of 3', det2: 'Determinant 2×2', cases2: 'Piecewise definition',
};
// The extended symbols (symbols.ts) name their keys the same way as the templates above.
for (const x of [...SYM_RELATIONS, ...SYM_ARROWS, ...SYM_LOGIC, ...SYM_MARKS]) KEY_NAMES[`op:${x.ch}`] = x.name;
for (const x of SYM_SETS) KEY_NAMES[`id:${x.ch}`] = x.name;
const Icon = ({ d }: { d: string }) => <svg className="nes-icon" viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const NAV: { token: string; label: string; d: string }[] = [
  { token: 'left', label: 'Move left', d: 'M15 5l-7 7 7 7' }, { token: 'right', label: 'Move right', d: 'M9 5l7 7-7 7' },
  { token: 'up', label: 'Move up', d: 'M5 15l7-7 7 7' }, { token: 'down', label: 'Move down', d: 'M5 9l7 7 7-7' },
  { token: 'backspace', label: 'Delete backward', d: 'M22 5H8.5L2 12l6.5 7H22zM12.2 9l6.2 6M18.4 9l-6.2 6' }, { token: 'delete', label: 'Delete forward', d: 'M2 5h13.5L22 12l-6.5 7H2zM5.6 9l6.2 6M11.8 9l-6.2 6' },
  { token: 'clear', label: 'Clear the expression', d: 'M6 6l12 12M18 6L6 18' },
];

/** The four arithmetic operators of the number pad: tinted so they are easy to find among the digits. */
const PAD_OPERATORS = new Set(['op:÷', 'op:×', 'op:−', 'op:+']);
/** The editing controls, in three clusters: where the caret goes, what is deleted, and the history. */
const NAV_CURSOR = NAV.filter((n) => ['left', 'right', 'up', 'down'].includes(n.token));
const NAV_DELETE = NAV.filter((n) => ['backspace', 'delete', 'clear'].includes(n.token));

export function NesKeyboard({ extraTabs, lead }: { extraTabs?: Tab[]; /** Sections that come first, the first of them open: the Time editor's Time section. */ lead?: Tab[] }) {
  const act = useActive();
  const [tab, setTab] = useState(lead?.[0]?.id ?? 'arith');
  const tabs = [...(lead ?? []), ...KEY_TABS, ...(extraTabs ?? [])];
  const cur = tabs.find((t) => t.id === tab) ?? tabs[0];
  const run = useCallback((token: string) => { if (!active) return; active.editor.token(token); active.focus(); }, []);
  const noDown = (e: React.SyntheticEvent) => e.preventDefault();
  const nameOf = (tk: string) => KEY_NAMES[tk] ? tr(KEY_NAMES[tk]) : tk.replace(/^\w+:/, '');
  const cols = cur.cols ?? DEFAULT_COLS;
  const groups = cur.pad && cur.pad < cur.keys.length ? [cur.keys.slice(0, cur.pad), cur.keys.slice(cur.pad)] : [cur.keys];
  const navKey = (n: { token: string; label: string; d: string }) => <Button key={n.token} type="button" size="sm" disabled={!act} aria-label={tr(n.label)} title={tr(n.label)} onMouseDown={noDown} onClick={() => run(n.token)}><Icon d={n.d} /></Button>;
  return (
    <div className="nes-kb" role="group" aria-label={tr('Mathematical keyboard')}>
      <div className="nes-tabs" role="tablist" aria-label={tr('Keyboard sections')}>
        {tabs.map((t) => <Button key={t.id} type="button" role="tab" size="sm" aria-pressed={t.id === cur.id} aria-selected={t.id === cur.id} onMouseDown={noDown} onClick={() => setTab(t.id)}>{tr(t.label)}</Button>)}
      </div>
      <div className="nes-panel" role="tabpanel">
        {groups.map((keys, g) => (
          <div key={g} className={`nes-keys${(cur.id === 'arith' || cur.id === 'time') && g === 0 ? ' nes-pad' : ''}`} style={{ '--cols': cols } as React.CSSProperties}>
            {keys.map((tk) => {
              const padded = (cur.id === 'arith' || cur.id === 'time') && g === 0;
              const digit = padded && /^\d$/.test(tk);
              const tinted = (PAD_OPERATORS.has(tk) && padded && cur.id === 'arith') || (cur.id === 'time' && tk.startsWith('unit:'));
              return (
                <Pressable key={tk} type="button" className={`nes-key${tinted ? ' opr' : ''}`} disabled={!act} aria-label={nameOf(tk)} title={nameOf(tk)} onMouseDown={noDown} onClick={() => run(tk)}>
                  <NesView row={faceOf(tk)} size={tk in KEY_FACES ? 12 : digit ? 17 : 15} label={nameOf(tk)} />
                </Pressable>
              );
            })}
          </div>
        ))}
      </div>
      <div className="nes-nav">
        <div className="nes-cluster" style={{ '--n': NAV_CURSOR.length } as React.CSSProperties}>{NAV_CURSOR.map(navKey)}</div>
        <div className="nes-cluster" style={{ '--n': NAV_DELETE.length } as React.CSSProperties}>{NAV_DELETE.map(navKey)}</div>
        <div className="nes-cluster" style={{ '--n': 2 } as React.CSSProperties}>
          <Button type="button" size="sm" disabled={!act || !act.editor.canUndo()} aria-label={tr('Undo')} title={tr('Undo')} onMouseDown={noDown} onClick={() => { act?.editor.undo(); act?.focus(); }}><Icon d="M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3" /></Button>
          <Button type="button" size="sm" disabled={!act || !act.editor.canRedo()} aria-label={tr('Redo')} title={tr('Redo')} onMouseDown={noDown} onClick={() => { act?.editor.redo(); act?.focus(); }}><Icon d="M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3" /></Button>
        </div>
      </div>
    </div>
  );
}

// ---- a list of expressions ---------------------------------------------------------------------------------------------------------------
/**
 * The field the inspector shows for an equation setting. `rows` is the stored structure; every change reports the new list.
 * With `multi`, expressions can be added and removed without any limit.
 */
export function NesField({ rows, onChange, multi = false, label, errors, time = false, vars = false }: { rows: Row[]; onChange: (rows: Row[]) => void; multi?: boolean; label: string; errors?: (string | undefined)[]; /** Offer the program's variables in these editors. */ vars?: boolean; /** A span of time: units are symbols, letters that spell a unit are gathered into one. */ time?: boolean }) {
  const editors = useRef<NesEditor[]>([]);
  const [, bump] = useState(0);
  const lastEmitted = useRef<string>('');
  // keep one editor per expression; rebuild when the stored structure changed from outside (undo of the whole app, a pin, another load)
  const key = JSON.stringify(rows);
  if (key !== lastEmitted.current) {
    const ed = editors.current;
    rows.forEach((r, i) => { if (!ed[i] || JSON.stringify(ed[i].state.root) !== JSON.stringify(r)) ed[i] = new NesEditor(r, time ? TIME_EDITOR : undefined); });
    ed.length = rows.length;
  }
  useEffect(() => { const e = editors.current[0]; if (e && !active) setActive({ editor: e, focus: () => {} }); }, []);
  const emit = useCallback(() => { const next = editors.current.map((e) => e.state.root); lastEmitted.current = JSON.stringify(next); onChange(next); }, [onChange]);
  const add = () => { editors.current.push(new NesEditor([], time ? TIME_EDITOR : undefined)); emit(); bump((n) => n + 1); };
  const remove = (i: number) => { editors.current.splice(i, 1); if (!editors.current.length) editors.current.push(new NesEditor([], time ? TIME_EDITOR : undefined)); emit(); bump((n) => n + 1); };
  return (
    <div className="nes-field">
      {editors.current.map((ed, i) => (
        <div className="nes-item" key={i}>
          {multi && <span className="nes-n" aria-hidden="true">{i + 1}</span>}
          <NesEditorView editor={ed} label={multi ? `${label} ${i + 1}` : label} onChange={emit} invalid={!!errors?.[i]} vars={vars} />
          {multi && editors.current.length > 1 && <Button type="button" size="sm" aria-label={tr('Remove this expression')} title={tr('Remove this expression')} onClick={() => remove(i)}>−</Button>}
        </div>
      ))}
      {errors?.filter(Boolean).map((m, i) => <p key={i} className="nes-msg bad" role="alert">{m}</p>)}
      {multi && <Button type="button" size="sm" onClick={add}>{tr('Add an expression')}</Button>}
      {editors.current.every((e) => e.state.root.length === 0) && <p className="nes-msg">{tr('Type with the keyboard, or use the mathematical keyboard below.')}</p>}
    </div>
  );
}
