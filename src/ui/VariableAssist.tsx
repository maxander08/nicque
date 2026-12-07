// Global variables in the editor. Any variable defined in a Variables module can be used in any setting of any module, but only where the user chose it:
// while you type a name in a setting that takes variables, a list under the field offers the variables that match it (arrow keys, Enter or Tab to use one,
// Esc, a click elsewhere or the “keep as text” row to leave the name as the ordinary text it is). Choosing one makes that name a *reference* in that setting
// (stored with the module, see core/globals.ts); only references are tinted in the field and filled in while the program runs.
// It works on the inspector's text fields (the ones marked with data-var-key) directly, so no setting needs to know about it. The NES editors use the same
// list (VarMenu) and the same rules. Fields that only name things (a variable's own name, the search boxes) are not marked, so they opt out.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useStore } from '../state/store';
import { REF_KEY, refsOf, setRef, splitVars } from '../core/globals';
import { VarMenu, suggestionsFor, useVarEntries, type MenuItem, type VarEntry } from './VarMenu';

/** The fields that take variables: the inspector's text and number fields that are marked for it (data-var-key = the setting, data-var-node = the module). */
const FIELD = '[data-var-key][data-var-node]';
const WORD_END = /[A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9_.\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]*$/;
const WORD_CHAR = /[A-Za-z0-9_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]/;

/** The box a list attaches to: the field's own container when it has one (a number field's box holds the input and its stepper), else the field itself. */
export const anchorOf = (el: Element): Element => el.closest('[data-var-anchor], .num-box') ?? el;

/** The module and setting a field belongs to, and the variables the user referenced in it. */
const target = (el: Field) => ({ node: el.getAttribute('data-var-node') ?? '', key: el.getAttribute('data-var-key') ?? '' });
function refsOfField(el: Field): string[] {
  const t = target(el);
  return refsOf(useStore.getState().project.graph.nodes[t.node]?.params, t.key);
}

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Open { el: Field; start: number; end: number; word: string; items: MenuItem[]; active: number }

const isField = (el: EventTarget | null): el is Field => {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled && !el.hasAttribute('data-var-skip') && el.matches(FIELD);
  if (el instanceof HTMLInputElement) return (el.type === 'text' || el.type === '') && !el.readOnly && !el.disabled && !el.hasAttribute('data-var-skip') && el.matches(FIELD);
  return false;
};

/** Every property that changes where a glyph lands inside a field. The overlay copies each one, so its text sits exactly on the field's text. */
const MIRROR = ['font-family', 'font-size', 'font-weight', 'font-style', 'font-stretch', 'font-kerning', 'font-optical-sizing', 'font-variant-ligatures', 'font-variant-numeric',
  'font-variant-caps', 'font-feature-settings', 'font-variation-settings', 'letter-spacing', 'word-spacing', 'line-height', 'text-transform', 'text-indent', 'text-align',
  'text-rendering', 'direction', 'tab-size', 'word-break', 'overflow-wrap', 'line-break', 'hyphens',
  'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width', 'box-sizing', 'border-radius'] as const;

interface Overlay { box: HTMLDivElement; inner: HTMLDivElement; text: string; names: string; key: string }
interface Edges { l: number; t: number; r: number; b: number }

/** The part of a field that can really be seen: its box cut down by every scrolling or clipping ancestor and by the window. Null when none of it shows. */
function visibleEdges(el: Field, r: DOMRect): Edges | null {
  let l = Math.max(r.left, 0), t = Math.max(r.top, 0), rt = Math.min(r.right, document.documentElement.clientWidth), b = Math.min(r.bottom, document.documentElement.clientHeight);
  for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
    const s = getComputedStyle(a);
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible' || s.contain.includes('paint') || s.clipPath !== 'none') {
      const q = a.getBoundingClientRect();
      const sx = a.offsetWidth ? q.width / a.offsetWidth : 1, sy = a.offsetHeight ? q.height / a.offsetHeight : 1;
      if (s.overflowX !== 'visible') { l = Math.max(l, q.left + a.clientLeft * sx); rt = Math.min(rt, q.left + (a.clientLeft + a.clientWidth) * sx); }
      if (s.overflowY !== 'visible') { t = Math.max(t, q.top + a.clientTop * sy); b = Math.min(b, q.top + (a.clientTop + a.clientHeight) * sy); }
    }
    // A fixed element is not cut by what it sits inside, so nothing further up can clip the field.
    if (s.position === 'fixed') break;
  }
  return rt - l > 0.5 && b - t > 0.5 ? { l, t, r: rt, b } : null;
}

/**
 * Tints the variable names inside the page's text fields, with a transparent copy of the field laid over it.
 * The names come from the program itself (not from the shared registry), so the tint can never disappear because something else rebuilt that registry.
 * Only a name the user referenced as a variable is tinted, by the same rule the program uses to put its value in (splitVars).
 */
function useHighlights(names: ReadonlySet<string>) {
  const live = useRef({ set: names, key: '' });
  live.current = { set: names, key: [...names].join('\u0001') };
  const active = names.size > 0;

  useEffect(() => {
    if (!active) return;
    const overlays = new Map<Field, Overlay>();
    const remove = (el: Field) => { overlays.get(el)?.box.remove(); overlays.delete(el); };
    const clear = () => { overlays.forEach((o) => o.box.remove()); overlays.clear(); };
    const hide = (o: Overlay) => { o.box.style.display = 'none'; };
    const pieces = (el: Field) => splitVars(el.value, live.current.set, refsOfField(el));

    const sync = (el: Field) => {
      const o = overlays.get(el);
      if (!o) return;
      if (!el.isConnected) return remove(el);
      const r = el.getBoundingClientRect();
      const w = el.offsetWidth, h = el.offsetHeight;
      if (!(r.width > 0 && r.height > 0 && w > 0 && h > 0)) return hide(o);
      const vis = visibleEdges(el, r);
      if (!vis) return hide(o);
      // Something covers the field (a dialog, a menu): leave the field alone.
      const y = vis.t + Math.min((vis.b - vis.t) / 2, 14), span = vis.r - vis.l, inset = Math.min(6, span / 2);
      for (const x of [vis.l + inset, vis.l + span / 2, vis.r - inset]) if (document.elementFromPoint(x, y) !== el) return hide(o);

      const cs = getComputedStyle(el);
      const ta = el instanceof HTMLTextAreaElement;
      const lang = el.closest('[lang]')?.getAttribute('lang') ?? '';
      const key = MIRROR.map((k) => cs.getPropertyValue(k)).join('|') + `|${ta ? el.clientWidth : 0}|${lang}|${o.box.className}`;
      const st = o.box.style;
      if (o.key !== key) {
        o.key = key;
        for (const k of MIRROR) st.setProperty(k, cs.getPropertyValue(k));
        // A text box wraps at its own width, which a scroll bar takes a slice of: leave the same slice free.
        if (ta) {
          const bar = Math.max(0, el.offsetWidth - el.clientWidth - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth));
          if (bar > 0) st.setProperty(cs.direction === 'rtl' ? 'padding-left' : 'padding-right', `${(parseFloat(cs.direction === 'rtl' ? cs.paddingLeft : cs.paddingRight) || 0) + bar}px`);
        } else st.setProperty('overflow-wrap', 'normal');
        if (lang) o.box.setAttribute('lang', lang); else o.box.removeAttribute('lang');
        o.text = '\u0000';
      }
      // The field may sit inside a zoomed or scaled area (the workspace): lay the copy out at the field's own size, then scale it to match.
      const sx = r.width / w, sy = r.height / h;
      st.display = ta ? 'block' : 'flex';
      st.left = `${r.left}px`; st.top = `${r.top}px`; st.width = `${w}px`; st.height = `${h}px`;
      st.transformOrigin = '0 0';
      st.transform = Math.abs(sx - 1) < 0.001 && Math.abs(sy - 1) < 0.001 ? '' : `scale(${sx}, ${sy})`;
      const cl = (vis.l - r.left) / sx, ct = (vis.t - r.top) / sy, cr = (r.right - vis.r) / sx, cb = (r.bottom - vis.b) / sy;
      st.clipPath = cl > 0.5 || ct > 0.5 || cr > 0.5 || cb > 0.5 ? `inset(${Math.max(0, ct)}px ${Math.max(0, cr)}px ${Math.max(0, cb)}px ${Math.max(0, cl)}px)` : '';
      o.inner.style.transform = `translate(${-el.scrollLeft}px, ${-el.scrollTop}px)`;

      const refKey = `${live.current.key}\u0002${refsOfField(el).join('\u0001')}`;
      if (o.text !== el.value || o.names !== refKey) {
        o.text = el.value; o.names = refKey;
        o.inner.textContent = '';
        for (const piece of pieces(el)) {
          if (piece.variable) { const s = document.createElement('span'); s.className = 'va-hl'; s.textContent = piece.text; o.inner.appendChild(s); } else o.inner.appendChild(document.createTextNode(piece.text));
        }
        // A trailing newline in a textarea needs a character after it to take up its line.
        if (ta && el.value.endsWith('\n')) o.inner.appendChild(document.createTextNode(' '));
      }
    };

    const refresh = (el: Field) => {
      if (!pieces(el).some((p) => p.variable)) return remove(el);
      if (!overlays.has(el)) {
        const box = document.createElement('div'), inner = document.createElement('div');
        box.className = el instanceof HTMLTextAreaElement ? 'va-box va-ta' : 'va-box'; box.setAttribute('aria-hidden', 'true');
        inner.className = 'va-inner';
        box.appendChild(inner);
        document.body.appendChild(box);
        overlays.set(el, { box, inner, text: '\u0000', names: '', key: '' });
      }
      sync(el);
    };

    let raf = 0, frame = 0, seenNames = live.current.key;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      if (document.hidden) return;
      if (frame++ % 6 === 0 || seenNames !== live.current.key) {
        seenNames = live.current.key;
        const seen = new Set<Field>();
        document.querySelectorAll<HTMLElement>('input, textarea').forEach((el) => { if (isField(el)) { seen.add(el); refresh(el); } });
        for (const el of [...overlays.keys()]) if (!seen.has(el)) remove(el);
      }
      overlays.forEach((_o, el) => sync(el));
    };
    raf = requestAnimationFrame(tick);
    const onInput = (e: Event) => { if (isField(e.target)) refresh(e.target); };
    document.addEventListener('input', onInput, true);
    return () => { cancelAnimationFrame(raf); document.removeEventListener('input', onInput, true); clear(); };
  }, [active]);
}

export function VariableAssist() {
  const entries = useVarEntries();
  const ref = useRef<readonly VarEntry[]>(entries);
  ref.current = entries;
  const [open, setOpen] = useState<Open | null>(null);
  const openRef = useRef<Open | null>(null);
  openRef.current = open;
  // A name the user turned down: the list stays away until that identifier is edited into something else.
  const dismissed = useRef<{ el: Field; start: number; word: string } | null>(null);
  const uid = useId().replace(/:/g, '');

  const names = useMemo<ReadonlySet<string>>(() => new Set(entries.map((e) => e.name)), [entries]);
  useHighlights(names);

  useEffect(() => {
    const close = () => setOpen(null);
    const update = (el: Field) => {
      if (!ref.current.length) return close();
      const pos = el.selectionStart ?? el.value.length;
      if (el.selectionEnd !== pos) return close();
      const m = WORD_END.exec(el.value.slice(0, pos));
      // The caret sits inside a longer word: nothing to complete.
      if (!m || WORD_CHAR.test(el.value.charAt(pos))) return close();
      const start = pos - m[0].length;
      const d = dismissed.current;
      if (d && d.el === el && d.start === start && d.word === m[0]) return close();
      const items = suggestionsFor(m[0], ref.current, refsOfField(el));
      if (!items.length) return close();
      setOpen({ el, start, end: pos, word: m[0], items, active: 0 });
    };
    const onInput = (e: Event) => { if ((e as InputEvent).isComposing) return; if (isField(e.target)) update(e.target); else close(); };
    const onKey = (e: KeyboardEvent) => {
      const o = openRef.current;
      if (!o || e.isComposing || e.target !== o.el) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const n = o.items.length;
        setOpen({ ...o, active: (o.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
      } else if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); e.stopPropagation();
        choose(o, o.items[o.active]);
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); dismiss(o); }
    };
    const onOut = (e: FocusEvent) => { if (isField(e.target)) close(); };
    // Moving the caret somewhere else (arrow keys, a click or a tap in the field) ends the suggestion.
    const onSelect = () => { const o = openRef.current; if (o && (o.el.selectionStart !== o.end || o.el.selectionEnd !== o.end)) close(); };
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusout', onOut);
    document.addEventListener('selectionchange', onSelect);
    return () => {
      document.removeEventListener('input', onInput);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusout', onOut);
      document.removeEventListener('selectionchange', onSelect);
    };
  }, []);

  // The field announces the list to assistive technology while it is open.
  useEffect(() => {
    if (!open) return;
    const el = open.el;
    const had = el.getAttribute('role');
    el.setAttribute('role', 'combobox');
    el.setAttribute('aria-autocomplete', 'list');
    el.setAttribute('aria-expanded', 'true');
    el.setAttribute('aria-controls', `va-${uid}`);
    el.setAttribute('aria-activedescendant', `va-${uid}-${open.active}`);
    return () => { ['aria-autocomplete', 'aria-expanded', 'aria-controls', 'aria-activedescendant'].forEach((a) => el.removeAttribute(a)); if (had === null) el.removeAttribute('role'); else el.setAttribute('role', had); };
  }, [open, uid]);

  /** Leave the name as the ordinary text it is. */
  function dismiss(o: Open) {
    dismissed.current = { el: o.el, start: o.start, word: o.word };
    setOpen(null);
  }

  /** Use the variable: the text and the reference are stored in one change, so the setting never holds the name without its reference. */
  function choose(o: Open, item: MenuItem | undefined) {
    if (!item) return;
    if (item.kind === 'keep') { dismiss(o); o.el.focus(); return; }
    const { el } = o;
    const { node, key } = target(el);
    const st = useStore.getState();
    const n = st.project.graph.nodes[node];
    if (!n) { setOpen(null); return; }
    const v = el.value;
    let text = v.slice(0, o.start) + item.name + v.slice(o.end);
    const max = el.maxLength > 0 ? el.maxLength : Infinity;
    if (text.length > max) { setOpen(null); return; }
    text = text.slice(0, max);
    const at = o.start + item.name.length;
    dismissed.current = null;
    setOpen(null);
    flushSync(() => st.setNodeParams(node, { [key]: text, [REF_KEY]: setRef(n.params, key, item.name, true) }, key));
    el.focus();
    if (el.value !== text) { // the field re-renders from its setting: wait for it before placing the caret
      requestAnimationFrame(() => { el.focus(); try { el.setSelectionRange(at, at); } catch { /* not a text field */ } });
    } else el.setSelectionRange(at, at);
  }

  if (!open) return null;
  return <VarMenu anchor={anchorOf(open.el)} items={open.items} active={open.active} id={`va-${uid}`} onActive={(i) => setOpen({ ...open, active: i })} onPick={(it) => choose(open, it)} />;
}
