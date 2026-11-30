// Global variables in the editor. Any variable defined in a Variables module can be used by name in any setting of any module, so while
// you type in a setting this offers the variables you have defined (a list under the field: arrow keys and Enter, or tap), and every name
// of a defined variable that sits in a field is tinted, so you can see at a glance which words are variables.
// It works on the page's text fields directly, so no setting needs to know about it. Fields that only name things (a variable's own name,
// the search boxes) opt out with data-var-skip.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/store';
import { splitVars } from '../core/globals';
import { variableNames } from '../core/nest';
import { shortText } from '../core/logic';
import { tr } from '../i18n';
import './varassist.css';

/** The fields that take variables: the inspector, the modules on the workspace, and anything that opts in. */
const FIELD = '.insp input, .insp textarea, .node input, .node textarea, [data-vars]';
const WORD_END = /[A-Za-z_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff][A-Za-z0-9_.\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]*$/;
const WORD_CHAR = /[A-Za-z0-9_\u00c0-\u024f\u0370-\u03ff\u0400-\u04ff\u3040-\u30ff\u3400-\u9fff]/;

type Field = HTMLInputElement | HTMLTextAreaElement;
interface Entry { name: string; hint: string }
interface Open { el: Field; start: number; end: number; items: Entry[]; active: number }

const isField = (el: EventTarget | null): el is Field => {
  if (el instanceof HTMLTextAreaElement) return !el.readOnly && !el.disabled && !el.hasAttribute('data-var-skip') && el.matches(FIELD);
  if (el instanceof HTMLInputElement) return (el.type === 'text' || el.type === '') && !el.readOnly && !el.disabled && !el.hasAttribute('data-var-skip') && el.matches(FIELD);
  return false;
};

function setValue(el: Field, v: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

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
 * Only a name that is a defined variable is tinted, by the same rule the program uses to put its value in (splitVars).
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
    const pieces = (value: string) => splitVars(value, live.current.set);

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

      if (o.text !== el.value || o.names !== live.current.key) {
        o.text = el.value; o.names = live.current.key;
        o.inner.textContent = '';
        for (const piece of pieces(el.value)) {
          if (piece.variable) { const s = document.createElement('span'); s.className = 'va-hl'; s.textContent = piece.text; o.inner.appendChild(s); } else o.inner.appendChild(document.createTextNode(piece.text));
        }
        // A trailing newline in a textarea needs a character after it to take up its line.
        if (ta && el.value.endsWith('\n')) o.inner.appendChild(document.createTextNode(' '));
      }
    };

    const refresh = (el: Field) => {
      if (!pieces(el.value).some((p) => p.variable)) return remove(el);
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
        document.querySelectorAll<HTMLElement>(FIELD).forEach((el) => { if (isField(el)) { seen.add(el); refresh(el); } });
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
  const graph = useStore((s) => s.project.graph);
  const entries = useMemo<Entry[]>(() => {
    const out: Entry[] = [], seen = new Set<string>();
    for (const n of Object.values(graph.nodes)) {
      if (n.type !== 'logic-variables') continue;
      for (const v of variableNames(n.params)) {
        if (seen.has(v.full) || !splitVars(v.full, new Set([v.full])).every((p) => p.variable)) continue;
        seen.add(v.full);
        out.push({ name: v.full, hint: shortText(n.params[`vv${v.path}`] ?? '0', 14) });
      }
    }
    return out;
  }, [graph]);
  const ref = useRef(entries);
  ref.current = entries;
  const [open, setOpen] = useState<Open | null>(null);
  const openRef = useRef<Open | null>(null);
  openRef.current = open;
  const inserting = useRef(false);

  const names = useMemo<ReadonlySet<string>>(() => new Set(entries.map((e) => e.name)), [entries]);
  useHighlights(names);

  useEffect(() => {
    const close = () => setOpen(null);
    const update = (el: Field) => {
      if (inserting.current || !ref.current.length) return close();
      const pos = el.selectionStart ?? el.value.length;
      if (el.selectionEnd !== pos) return close();
      const m = WORD_END.exec(el.value.slice(0, pos));
      // The caret sits inside a longer word: nothing to complete.
      if (!m || WORD_CHAR.test(el.value.charAt(pos))) return close();
      const word = m[0].toLowerCase();
      const items = ref.current.filter((e) => e.name.toLowerCase().startsWith(word)).slice(0, 8);
      if (!items.length) return close();
      setOpen({ el, start: pos - m[0].length, end: pos, items, active: 0 });
    };
    const onInput = (e: Event) => { if ((e as InputEvent).isComposing) return; if (isField(e.target)) update(e.target); else close(); };
    const onKey = (e: KeyboardEvent) => {
      const o = openRef.current;
      if (!o || e.isComposing) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault(); e.stopPropagation();
        const n = o.items.length;
        setOpen({ ...o, active: (o.active + (e.key === 'ArrowDown' ? 1 : n - 1)) % n });
      } else if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault(); e.stopPropagation();
        choose(o, o.items[o.active]);
      } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    };
    const onOut = (e: FocusEvent) => { if (isField(e.target)) close(); };
    const onScroll = () => { if (openRef.current) close(); };
    document.addEventListener('input', onInput);
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('focusout', onOut);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('input', onInput);
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('focusout', onOut);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  function choose(o: Open, item: Entry | undefined) {
    if (!item) return;
    const { el } = o;
    const v = el.value;
    inserting.current = true;
    try {
      setValue(el, v.slice(0, o.start) + item.name + v.slice(o.end));
      const at = o.start + item.name.length;
      el.setSelectionRange(at, at);
    } finally { inserting.current = false; }
    setOpen(null);
    el.focus();
  }

  if (!open) return null;
  const r = open.el.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const width = Math.min(Math.max(r.width, 200), vw - 16);
  const left = Math.max(8, Math.min(r.left, vw - width - 8));
  const below = vh - r.bottom > 190 || vh - r.bottom > r.top;
  const pos: React.CSSProperties = below ? { top: r.bottom + 4 } : { bottom: vh - r.top + 4 };
  return createPortal(
    <ul className="va-list" role="listbox" aria-label={tr('Variables')} style={{ left, width, ...pos }} onMouseDown={(e) => e.preventDefault()}>
      {open.items.map((it, i) => (
        <li key={it.name} role="option" aria-selected={i === open.active} className={i === open.active ? 'on' : ''}
          onMouseEnter={() => setOpen({ ...open, active: i })} onClick={() => choose(open, it)}>
          <span className="va-name">{it.name}</span>
          <span className="va-hint">{tr('variable')} · {it.hint}</span>
        </li>
      ))}
    </ul>,
    document.body,
  );
}
