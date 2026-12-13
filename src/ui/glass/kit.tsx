// THE canonical component layer of Nicque. Every button, field, switch, slider, select, stepper, segmented control, checkbox and
// tooltip in the application comes from this file; nothing outside `src/components/ui/*` (the Liquid Glass library, installed
// with the shadcn registry) and this file may render a raw <button>, <input>, <select> or <textarea>. `canonical-ui.contract.test.ts`
// enforces that, so the correct implementation is also the only one that compiles into the build.
//
// Material: components never decide glass vs. opaque themselves. They leave the library's `glass` prop unset, so it is inherited from
// the global Liquid Glass setting (appearance.tsx → LiquidGlassProvider) and flips live, in portals and in components mounted later.
// Dialogs, popovers and menus are glass surfaces; fields inside them automatically use the library's flat "over-glass" fill.
//
// Vocabulary (variants are fixed here, not at call sites):
//   Button        primary → variant="default"   secondary → "secondary" (default)   ghost / tertiary → "ghost"   destructive → "destructive"
//                 sizes: sm (28 px desktop · 36 px touch)  ·  default (32 · 46)
//   IconButton    icon-only ghost button, 32 px (44 px touch) with tooltip + accessible name, `on` = pressed state
//   TextField / TextArea / SearchField / Combo    one text-entry anatomy: 28 px, pill (single line) or 9 px corners (multi-line)
//   Switch · Checkbox · Segmented · Select · Slider · Stepper · FilePick
//
// MOTION CONTRACT (see MOTION_CONTRACT in ../motion.ts; each row is pinned by a test). All motion is subject to Reduce Motion, which is
// read from the global appearance state (data-motion on <html>, LiquidGlassMotionContext, MotionConfig, motion.ts):
//   Button        hover 120 ms colour, press = library spring scale, release springs back; focus ring instant; disabled has no motion
//   TextField     border/ring colour 180 ms on focus and validation; never animates typing or the caret
//   Switch        track and thumb move together (library spring); reduced: thumb jumps, the state is still shown by position and colour
//   Checkbox      tick pops in (library spring); reduced: tick appears at once
//   Segmented     selected segment changes fill (140 ms); no content movement
//   Select        menu fades/scales from its anchor (origin-aware); reduced: appears at once, still anchored
//   Slider        thumb tracks the pointer 1:1 with no easing; the lens/press effect is decorative and drops when reduced
//   Stepper       the value changes immediately on press; holding repeats after 420 ms, then every 70 ms; no easing on repeat
//   Tooltip       delayed fade, no flicker when moving between triggers; reduced: no fade
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from 'cn';
import { Button as LibButton, type ButtonProps } from '@/components/ui/button';
import { Input, type InputProps } from '@/components/ui/input';
import { Textarea, type TextareaProps } from '@/components/ui/textarea';
import { Switch as LibSwitch } from '@/components/ui/switch';
import { Checkbox as LibCheckbox } from '@/components/ui/checkbox';
import { Slider as LibSlider } from '@/components/ui/slider';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Select as LibSelect, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { Icon } from '../icons';
import { tr } from '../../i18n';

export type { ButtonProps };

// ---- Tooltip -----------------------------------------------------------------------------------------------------------------------------------

export function Tip({ label, side = 'bottom', children }: { label: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side} sideOffset={8}>{label}</TooltipContent>
    </Tooltip>
  );
}

// ---- Buttons -----------------------------------------------------------------------------------------------------------------------------------

/** Material rule: secondary / destructive = clear glass; primary (solid light capsule) and ghost (flat) are NOT glass: the library's
 *  prominent glass adds an accent-coloured drop shadow, which has no place in a neutral black/grey interface. */
export function Button({ variant = 'secondary', className, glass, ...p }: ButtonProps) {
  return <LibButton type="button" variant={variant} glass={glass ?? (variant === 'default' || variant === 'ghost' || variant === 'link' ? false : undefined)} className={cn('shrink-0', variant === 'default' && 'text-black!', className)} {...p} />;
}

/** Row / card / link-style press target (library rows, docs cards, saved programs, menu items, tabs-as-text). It is not a capsule: the feature
 *  supplies the layout and surface, the system supplies semantics and the interaction contract (focus ring, hover, press, disabled; see
 *  `.k-press` in material.css) so every such target responds the same way. */
export function Pressable({ className, type = 'button', ...p }: React.ComponentProps<'button'>) {
  return <button type={type} className={cn('k-press', className)} {...p} />;
}

export interface IconButtonProps extends Omit<ButtonProps, 'children'> {
  icon: string;
  /** Accessible name AND tooltip text. */
  label: string;
  tip?: ReactNode;
  on?: boolean;
  iconSize?: number;
  /** Tooltip side. */
  side?: 'top' | 'bottom' | 'left' | 'right';
  /** Skip the tooltip (only where the label is already visible next to the button). */
  noTip?: boolean;
}

/** Icon-only button: 32 px on desktop, 44 px on touch (library `icon` size), tooltip + accessible name always present. */
export function IconButton({ icon, label, tip, on, iconSize = 16, className, variant = 'ghost', side, noTip, size = 'icon', ...p }: IconButtonProps) {
  const btn = (
    <Button variant={variant} size={size} aria-label={label} aria-pressed={on === undefined ? undefined : on} data-on={on ? 'true' : undefined} className={cn('gl-tb', className)} {...p}>
      <Icon name={icon} size={iconSize} />
    </Button>
  );
  return noTip ? btn : <Tip label={tip ?? label} side={side}>{btn}</Tip>;
}

// ---- Text entry --------------------------------------------------------------------------------------------------------------------------------

export type TextFieldProps = InputProps & { invalid?: boolean };

/** The one single-line text field (text, number-as-text, password, expression…). 28 px on desktop, 44 px on touch. */
export function TextField({ invalid, size = 'sm', className, ...p }: TextFieldProps) {
  return <Input size={size} aria-invalid={invalid || p['aria-invalid']} className={className} {...p} />;
}

export type TextAreaProps = TextareaProps & { invalid?: boolean };

/** The one multi-line field. */
export function TextArea({ invalid, size = 'sm', className, ...p }: TextAreaProps) {
  return <Textarea size={size} aria-invalid={invalid || p['aria-invalid']} className={className} {...p} />;
}

/** Search field: leading magnifier, trailing clear button. The icon sits in the field's optical centre (14 px box, 10 px inset). */
export function SearchField({ value, onValueChange, onClear, className, wrapClassName, ref, ...p }: Omit<TextFieldProps, 'value' | 'type'> & { value: string; onValueChange: (v: string) => void; onClear?: () => void; wrapClassName?: string }) {
  return (
    <div className={cn('relative flex w-full items-center', wrapClassName)} data-slot="search-field">
      <Icon name="search" size={14} className="pointer-events-none absolute start-3 z-10 text-muted-foreground" />
      <TextField ref={ref} type="search" value={value} onChange={(e) => onValueChange(e.target.value)} className={cn('ps-8 pe-8 md:ps-8 md:pe-8 [&::-webkit-search-cancel-button]:hidden', className)} {...p} />
      {value && (
        <IconButton icon="close" iconSize={12} size="icon-xs" label={tr('Clear search')} className="absolute end-1 z-10" onClick={() => { onValueChange(''); onClear?.(); }} />
      )}
    </div>
  );
}

// ---- Switch · checkbox · segmented ------------------------------------------------------------------------------------------------------------------

export function Switch({ checked, onChange, label, id, disabled, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string; disabled?: boolean; className?: string }) {
  return <LibSwitch id={id} checked={checked} onCheckedChange={(v) => onChange(!!v)} aria-label={label} disabled={disabled} className={className} />;
}

export function Checkbox({ checked, onChange, children, disabled, id, className, label }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean; id?: string; className?: string; label?: string }) {
  const uid = useId();
  const cid = id ?? uid;
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <LibCheckbox id={cid} checked={checked} onCheckedChange={(v) => onChange(!!v)} disabled={disabled} aria-label={label} />
      {children !== undefined && <label htmlFor={cid} className="text-[length:var(--fs-input)] leading-[var(--lh-ui)]">{children}</label>}
    </span>
  );
}

export interface Opt { value: string; label: string; disabled?: boolean }

/** Exclusive choice among a few short options, drawn as one segmented capsule. */
export function Segmented({ value, options, onChange, label, disabled, id, className }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string; name?: string; disabled?: boolean; id?: string; className?: string }) {
  return (
    <ToggleGroup id={id} value={[value]} onValueChange={(v) => { const n = v[0]; if (n !== undefined && n !== value) onChange(n); }} aria-label={label} disabled={disabled} size="sm" className={cn('w-full', className)}>
      {options.map((o) => <ToggleGroupItem key={o.value} value={o.value} disabled={o.disabled} title={o.label} className="min-w-0 flex-1 truncate">{o.label}</ToggleGroupItem>)}
    </ToggleGroup>
  );
}

// ---- Select ------------------------------------------------------------------------------------------------------------------------------------

export function Select({ value, options, onChange, id, label, disabled, className }: { value: string; options: Opt[]; onChange: (v: string) => void; id?: string; label?: string; disabled?: boolean; className?: string }) {
  const items = Object.fromEntries(options.map((o) => [o.value, o.label]));
  return (
    <LibSelect value={value} items={items} disabled={disabled} onValueChange={(v) => { if (v != null && v !== value) onChange(v); }}>
      <SelectTrigger id={id} aria-label={label} size="sm" className={cn('w-full', className)}><SelectValue /></SelectTrigger>
      <SelectContent>
        {options.map((o) => <SelectItem key={o.value} value={o.value} disabled={o.disabled}>{o.label}</SelectItem>)}
      </SelectContent>
    </LibSelect>
  );
}

// ---- Slider ------------------------------------------------------------------------------------------------------------------------------------

export interface SliderProps {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  label: string; valueText?: string; disabled?: boolean; id?: string; className?: string; onKeyDown?: React.KeyboardEventHandler<HTMLElement>;
}

export function Slider({ value, min, max, step = 1, onChange, label, valueText, disabled, id, className, onKeyDown }: SliderProps) {
  return (
    <LibSlider id={id} value={value} min={min} max={max} step={step} disabled={disabled} aria-label={label} aria-valuetext={valueText} onKeyDown={onKeyDown} className={cn('flex-1', className)}
      onValueChange={(v) => { const n = Array.isArray(v) ? v[0] : v; if (typeof n === 'number' && n !== value) onChange(n); }} />
  );
}

// ---- Stepper -----------------------------------------------------------------------------------------------------------------------------------

/** Two segments, − and +. Holding a segment repeats; Shift moves ten times as far. The value changes on press, with no easing. */
export function Stepper({ onStep, canDec = true, canInc = true, label, disabled }: { onStep: (dir: 1 | -1, big: boolean) => void; canDec?: boolean; canInc?: boolean; label: string; disabled?: boolean }) {
  const timer = useRef<number | undefined>(undefined);
  const stop = useCallback(() => { window.clearTimeout(timer.current); window.clearInterval(timer.current); timer.current = undefined; }, []);
  useEffect(() => stop, [stop]);
  const start = (dir: 1 | -1, e: React.PointerEvent) => {
    if (e.button > 0) return;
    const big = e.shiftKey;
    onStep(dir, big);
    stop();
    timer.current = window.setTimeout(() => { timer.current = window.setInterval(() => onStep(dir, big), 70); }, 420);
  };
  const seg = (dir: 1 | -1, can: boolean) => (
    <Button variant="secondary" size="icon-xs" tabIndex={-1} disabled={disabled || !can} aria-label={dir > 0 ? tr('Increase {label}', { label }) : tr('Decrease {label}', { label })}
      onPointerDown={(e) => { e.preventDefault(); start(dir, e); }} onPointerUp={stop} onPointerLeave={stop} onPointerCancel={stop}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onStep(dir, e.shiftKey); } }}>
      <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true" focusable="false">{dir > 0 ? <path d="M5 1.5v7M1.5 5h7" /> : <path d="M1.5 5h7" />}</svg>
    </Button>
  );
  return <div className="inline-flex shrink-0 items-center gap-1" role="group" aria-label={tr('Step {label}', { label })}>{seg(-1, canDec)}{seg(1, canInc)}</div>;
}

// ---- File chooser ------------------------------------------------------------------------------------------------------------------------------

export function FilePick({ accept, onFile, id, label }: { accept?: string; onFile: (f: File) => void; id?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Button id={id} size="sm" onClick={() => input.current?.click()}>{label ?? tr('Choose file…')}</Button>
      <span className="min-w-0 flex-1 truncate text-muted-foreground" title={name}>{name || tr('No file chosen')}</span>
      <input ref={input} type="file" accept={accept} hidden tabIndex={-1} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) { setName(f.name); onFile(f); } }} />
    </div>
  );
}

// ---- Text field with suggestions ------------------------------------------------------------------------------------------------------------------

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
  const host = (field.current?.closest('[role="dialog"], .g-panel') as HTMLElement | null) ?? document.body;
  return (
    <>
      <TextField ref={field} id={id} type="text" role="combobox" aria-expanded={hits.length > 0} aria-autocomplete="list" aria-controls={hits.length ? uid : undefined} aria-activedescendant={active >= 0 ? `${uid}-${active}` : undefined}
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
        <div id={uid} className="k-pop" data-k-popup role="listbox" aria-label={placeholder ?? tr('Suggestions')} style={box}>
          {hits.map((s, i) => <div key={s} id={`${uid}-${i}`} role="option" aria-selected={i === active} className="k-pop-opt" data-active={i === active ? 'true' : undefined} onPointerDown={(e) => { e.preventDefault(); pick(s); }}><span>{s}</span></div>)}
        </div>, host)}
    </>
  );
}
