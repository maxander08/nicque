// The GUI's own form controls, drawn with the --k-* tokens of the GUI layer (see controls.css) instead of the browser's: a slider with a
// filled track, a pop-up button with a listbox menu, a checkbox with a visible tick, a segmented radio group, a two-segment stepper and
// a file chooser. They sit in the shell (inspector, dialogs, Projector window, Gosling); nodes keep their own faces.
//
// Apple HIG, as applied here: a slider fills its track up to the thumb and is paired with a text field and a stepper (sliders.md);
// a stepper is two segments next to the value it changes, and Shift-click moves ten times as far (steppers.md); a pop-up button shows
// the current choice and opens a flat list of exclusive options (pop-up-buttons.md); a toggle’s state never relies on colour alone
// (toggles.md: a tick, an underline); controls reach 44 pt on touch (accessibility.md); Reduce Motion is respected.
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { tr } from '../i18n';
import './controls.css';

const decimals = (step: number) => (String(step).split('.')[1] ?? '').replace(/e.*/, '').length;
const clampTo = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---- Slider ---------------------------------------------------------------------------------------------------------------------------------

export interface SliderProps {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  label: string; valueText?: string; disabled?: boolean; id?: string; className?: string;
}

export function Slider({ value, min, max, step = 1, onChange, label, valueText, disabled, id, className }: SliderProps) {
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const span = max - min || 1;
  const snap = useCallback((v: number) => {
    const s = step > 0 ? Math.round((v - min) / step) * step + min : v;
    return clampTo(Number(s.toFixed(Math.min(10, decimals(step)))), min, max);
  }, [min, max, step]);
  const frac = clampTo((value - min) / span, 0, 1);
  const set = (v: number) => { const n = snap(v); if (n !== value) onChange(n); };
  const fromX = (x: number) => {
    const r = track.current!.getBoundingClientRect();
    set(min + clampTo((x - r.left) / (r.width || 1), 0, 1) * span);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (disabled) return;
    const big = e.shiftKey ? 10 : 1;
    const k = e.key;
    let v: number | null = null;
    if (k === 'ArrowRight' || k === 'ArrowUp') v = value + step * big;
    else if (k === 'ArrowLeft' || k === 'ArrowDown') v = value - step * big;
    else if (k === 'PageUp') v = value + Math.max(step, span / 10);
    else if (k === 'PageDown') v = value - Math.max(step, span / 10);
    else if (k === 'Home') v = min;
    else if (k === 'End') v = max;
    if (v === null) return;
    e.preventDefault();
    e.stopPropagation();
    set(v);
  };
  return (
    <div id={id} className={`ks ${className ?? ''}`} role="slider" tabIndex={disabled ? -1 : 0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value}
      aria-valuetext={valueText} aria-disabled={disabled || undefined} aria-orientation="horizontal" style={{ '--p': `${frac * 100}%` } as CSSProperties} onKeyDown={onKey}
      onPointerDown={(e) => { if (disabled || e.button > 0) return; drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); fromX(e.clientX); }}
      onPointerMove={(e) => { if (drag.current) fromX(e.clientX); }}
      onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
      <div ref={track} className="ks-track"><i className="ks-fill" /><i className="ks-thumb" /></div>
    </div>
  );
}

// ---- Pop-up button (select) ----------------------------------------------------------------------------------------------------------------

export interface Opt { value: string; label: string; disabled?: boolean }

const Chevron = () => <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M2.5 4.5 6 8l3.5-3.5" /></svg>;
const Tick = ({ size = 12 }: { size?: number }) => <svg width={size} height={size} viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="m2.5 6.4 2.4 2.4 4.6-5.2" /></svg>;

export function Select({ value, options, onChange, id, label, disabled, className }: {
  value: string; options: Opt[]; onChange: (v: string) => void; id?: string; label?: string; disabled?: boolean; className?: string;
}) {
  const uid = useId();
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const typed = useRef({ s: '', t: 0 });
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [box, setBox] = useState<CSSProperties>({});
  const [sheet, setSheet] = useState(false);
  const current = options.find((o) => o.value === value);
  const enabled = (i: number) => !!options[i] && !options[i].disabled;
  const firstFrom = (i: number, dir: 1 | -1) => { for (let k = i; k >= 0 && k < options.length; k += dir) if (enabled(k)) return k; return -1; };

  const place = useCallback(() => {
    const b = btn.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const small = window.innerWidth <= 640;
    setSheet(small);
    if (small) { setBox({}); return; }
    const room = window.innerHeight - r.bottom - 8, above = r.top - 8;
    const flip = room < 200 && above > room;
    const h = Math.min(320, Math.max(120, flip ? above : room));
    const left = Math.min(r.left, window.innerWidth - Math.max(r.width, 180) - 8);
    setBox({ left: Math.max(8, left), minWidth: r.width, maxHeight: h, ...(flip ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }) });
  }, []);

  const openMenu = () => {
    if (disabled) return;
    const at = options.findIndex((o) => o.value === value);
    setActive(enabled(at) ? at : Math.max(0, firstFrom(0, 1)));
    place();
    setOpen(true);
  };
  const close = useCallback((refocus = true) => { setOpen(false); if (refocus) btn.current?.focus(); }, []);
  const choose = (i: number) => { if (!enabled(i)) return; onChange(options[i].value); close(); };

  useLayoutEffect(() => { if (open) pop.current?.focus({ preventScroll: true }); }, [open]);
  useEffect(() => {
    if (!open) return;
    pop.current?.querySelector<HTMLElement>(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active]);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) close(false); };
    const move = () => place();
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', move);
    window.addEventListener('scroll', move, true);
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', move); window.removeEventListener('scroll', move, true); };
  }, [open, close, place]);

  const onButtonKey = (e: React.KeyboardEvent) => {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openMenu(); }
  };
  const onListKey = (e: React.KeyboardEvent) => {
    const k = e.key;
    if (k === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); return; }
    if (k === 'Tab') { close(false); return; }
    if (k === 'ArrowDown') { e.preventDefault(); const n = firstFrom(active + 1, 1); if (n >= 0) setActive(n); }
    else if (k === 'ArrowUp') { e.preventDefault(); const n = firstFrom(active - 1, -1); if (n >= 0) setActive(n); }
    else if (k === 'Home') { e.preventDefault(); setActive(Math.max(0, firstFrom(0, 1))); }
    else if (k === 'End') { e.preventDefault(); setActive(Math.max(0, firstFrom(options.length - 1, -1))); }
    else if (k === 'Enter' || k === ' ') { e.preventDefault(); choose(active); }
    else if (k.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const now = Date.now();
      const t = typed.current;
      t.s = now - t.t > 700 ? k.toLowerCase() : t.s + k.toLowerCase();
      t.t = now;
      const n = options.findIndex((o, i) => enabled(i) && o.label.toLowerCase().startsWith(t.s));
      if (n >= 0) setActive(n);
    }
  };

  const host = (btn.current?.closest('.modal, .g-panel') as HTMLElement | null) ?? document.body;
  return (
    <>
      <button ref={btn} id={id} type="button" className={`kselect ${className ?? ''}`} role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? uid : undefined}
        aria-label={label} disabled={disabled} onClick={() => (open ? close() : openMenu())} onKeyDown={onButtonKey}>
        <span className="kselect-label">{current?.label ?? value}</span>
        <Chevron />
      </button>
      {open && createPortal(
        <div ref={pop} id={uid} className={`kselect-pop ${sheet ? 'sheet' : ''}`} data-k-popup role="listbox" tabIndex={-1} aria-label={label} aria-activedescendant={`${uid}-${active}`}
          style={box} onKeyDown={onListKey}>
          {options.map((o, i) => (
            <div key={o.value} id={`${uid}-${i}`} data-i={i} role="option" aria-selected={o.value === value} aria-disabled={o.disabled || undefined}
              className={`kselect-opt ${i === active ? 'active' : ''}`} onPointerMove={() => { if (!o.disabled && i !== active) setActive(i); }} onClick={() => choose(i)}>
              <span className="kselect-text">{o.label}</span>
              {o.value === value && <Tick />}
            </div>
          ))}
        </div>, host)}
    </>
  );
}

// ---- Checkbox -----------------------------------------------------------------------------------------------------------------------------------

export function Checkbox({ checked, onChange, children, disabled, id, className }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean; id?: string; className?: string }) {
  return (
    <label className={`kc ${className ?? ''}`}>
      <input id={id} type="checkbox" className="kc-input" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span className="kc-box"><Tick size={11} /></span>
      {children !== undefined && <span className="kc-text">{children}</span>}
    </label>
  );
}

// ---- Radio group (segmented) ------------------------------------------------------------------------------------------------------------------

export function RadioGroup({ value, options, onChange, label, name, disabled, id }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string; name?: string; disabled?: boolean; id?: string }) {
  const uid = useId();
  return (
    <div id={id} className="kr" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.value} className="kr-opt" title={o.label}>
          <input type="radio" name={name ?? uid} value={o.value} checked={o.value === value} disabled={disabled || o.disabled} onChange={() => onChange(o.value)} />
          <span>{o.label}</span>
        </label>
      ))}
    </div>
  );
}

// ---- Stepper ------------------------------------------------------------------------------------------------------------------------------------

/** Two segments, − and +. Holding a segment repeats; Shift moves ten times as far. */
export function Stepper({ onStep, canDec = true, canInc = true, label, disabled }: { onStep: (dir: 1 | -1, big: boolean) => void; canDec?: boolean; canInc?: boolean; label: string; disabled?: boolean }) {
  const timer = useRef<number | undefined>(undefined);
  const stop = () => { window.clearTimeout(timer.current); window.clearInterval(timer.current); timer.current = undefined; };
  useEffect(() => stop, []);
  const start = (dir: 1 | -1, e: React.PointerEvent) => {
    if (e.button > 0) return;
    const big = e.shiftKey;
    onStep(dir, big);
    stop();
    timer.current = window.setTimeout(() => { timer.current = window.setInterval(() => onStep(dir, big), 70); }, 420);
  };
  const seg = (dir: 1 | -1, can: boolean) => (
    <button type="button" tabIndex={-1} disabled={disabled || !can} aria-label={dir > 0 ? tr('Increase {label}', { label }) : tr('Decrease {label}', { label })}
      onPointerDown={(e) => { e.preventDefault(); start(dir, e); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onStep(dir, e.shiftKey); } }}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false">{dir > 0 ? <path d="M5 1.5v7M1.5 5h7" /> : <path d="M1.5 5h7" />}</svg>
    </button>
  );
  return <div className="kst" role="group" aria-label={tr('Step {label}', { label })}>{seg(-1, canDec)}{seg(1, canInc)}</div>;
}

// ---- File chooser -------------------------------------------------------------------------------------------------------------------------------

export function FilePick({ accept, onFile, id, label }: { accept?: string; onFile: (f: File) => void; id?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  return (
    <div className="kfile">
      <button id={id} type="button" className="btn" onClick={() => input.current?.click()}>{label ?? tr('Choose file…')}</button>
      <span className="kfile-name" title={name}>{name || tr('No file chosen')}</span>
      <input ref={input} type="file" accept={accept} hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setName(f.name); onFile(f); } }} />
    </div>
  );
}

// ---- Text field with suggestions (replaces <datalist>) --------------------------------------------------------------------------------------

/** A text field that offers matching suggestions in a menu drawn by the app. The value stays free text. */
export function Combo({ value, onChange, suggest, id, maxLength, placeholder }: { value: string; onChange: (v: string) => void; suggest: () => string[]; id?: string; maxLength?: number; placeholder?: string }) {
  const uid = useId();
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [box, setBox] = useState<CSSProperties>({});
  const list = useRef<string[] | null>(null);
  const q = value.trim().toLowerCase();
  const hits = open && q ? (list.current ??= suggest()).filter((s) => s.toLowerCase().includes(q) && s.toLowerCase() !== q).sort((a, b) => Number(b.toLowerCase().startsWith(q)) - Number(a.toLowerCase().startsWith(q))).slice(0, 8) : [];
  const place = () => {
    const r = field.current?.getBoundingClientRect();
    if (r) setBox({ left: r.left, top: r.bottom + 2, width: r.width });
  };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!field.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest?.('[data-k-popup]')) setOpen(false); };
    document.addEventListener('pointerdown', away, true);
    window.addEventListener('resize', place);
    return () => { document.removeEventListener('pointerdown', away, true); window.removeEventListener('resize', place); };
  }, [open]);
  const pick = (s: string) => { onChange(s); setOpen(false); setActive(-1); field.current?.focus(); };
  const host = (field.current?.closest('.modal, .g-panel') as HTMLElement | null) ?? document.body;
  return (
    <>
      <input ref={field} id={id} type="text" role="combobox" aria-expanded={hits.length > 0} aria-autocomplete="list" aria-controls={hits.length ? uid : undefined} aria-activedescendant={active >= 0 ? `${uid}-${active}` : undefined}
        value={value} maxLength={maxLength} placeholder={placeholder} spellCheck={false} autoComplete="off"
        onChange={(e) => { onChange(e.target.value); setActive(-1); place(); setOpen(true); }} onFocus={() => { place(); }}
        onKeyDown={(e) => {
          if (!hits.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((active + 1) % hits.length); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((active - 1 + hits.length) % hits.length); }
          else if (e.key === 'Enter' && active >= 0) { e.preventDefault(); pick(hits[active]); }
          else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setOpen(false); }
        }} />
      {hits.length > 0 && createPortal(
        <div id={uid} className="kselect-pop kcombo-pop" data-k-popup role="listbox" aria-label={placeholder ?? tr('Suggestions')} style={box}>
          {hits.map((s, i) => <div key={s} id={`${uid}-${i}`} role="option" aria-selected={i === active} className={`kselect-opt ${i === active ? 'active' : ''}`} onPointerDown={(e) => { e.preventDefault(); pick(s); }}><span className="kselect-text">{s}</span></div>)}
        </div>, host)}
    </>
  );
}
