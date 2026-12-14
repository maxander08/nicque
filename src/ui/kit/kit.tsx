// THE canonical component layer of Nicque. Every button, field, switch, slider, select, stepper, segmented control, checkbox and
// tooltip in the application comes from this file (plus the dialog / tabs surfaces in ./overlay.tsx); nothing else may render a raw
// <button>, <input>, <select> or <textarea>. `canonical-ui.contract.test.ts` enforces that, so the correct implementation is also the
// only one that compiles into the build.
//
// Implementation: accessible behaviour comes from `@base-ui/react` (switch, checkbox, slider, select, toggle-group, tooltip); every
// pixel comes from ./kit.css, one stylesheet driven by the shared tokens (tokens.css spacing, chrome.css palette and radii). The
// documented styling contract is the `data-slot` attribute of each part and the `data-variant` / `data-size` / `data-on` states.
// There is no material switch: surfaces are opaque graphite, and nested radii are derived (inner = outer − padding − border).
//
// Vocabulary (variants are fixed here, not at call sites):
//   Button        primary → variant="default"   secondary → "secondary" (default)   ghost / tertiary → "ghost"   destructive → "destructive"
//                 sizes: sm (28 px desktop · 36 px touch) · default (32 · 44) · lg (40 · 48) · icon-xs / icon-sm / icon
//   IconButton    icon-only ghost button, 32 px (44 px touch) with tooltip + accessible name, `on` = pressed state
//   TextField / TextArea / SearchField / Combo    one text-entry anatomy: 28 px, 8 px corners (single line and multi-line alike)
//   Switch · Checkbox · Segmented · Select · Slider · Stepper · FilePick
//
// MOTION CONTRACT (see MOTION_CONTRACT in ../motion.ts; each row is pinned by a test). All motion is subject to Reduce Motion, which is
// read from the global appearance state (data-motion on <html>, MotionConfig, motion.ts): kit.css and material.css collapse every
// transition and animation to 1 ms when data-motion="reduced".
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type ComponentProps, type ReactElement, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { cn } from 'cn';
import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox';
import { Slider as SliderPrimitive } from '@base-ui/react/slider';
import { Select as SelectPrimitive } from '@base-ui/react/select';
import { ToggleGroup as ToggleGroupPrimitive } from '@base-ui/react/toggle-group';
import { Toggle as TogglePrimitive } from '@base-ui/react/toggle';
import { Tooltip as TooltipPrimitive } from '@base-ui/react/tooltip';
import { Icon } from '../icons';
import { tr } from '../../i18n';

// ---- Tooltip -----------------------------------------------------------------------------------------------------------------------------------

/** Mounted once at the root. No open delay (a label should appear when it is asked for), but it never flickers between neighbours. */
export const TooltipProvider = ({ children }: { children: ReactNode }) => (
  <TooltipPrimitive.Provider delay={0} closeDelay={0} timeout={300}>{children}</TooltipPrimitive.Provider>
);

export function Tip({ label, side = 'bottom', children }: { label: ReactNode; side?: 'top' | 'bottom' | 'left' | 'right'; children: ReactElement }) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger render={children} />
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Positioner side={side} sideOffset={8} className="k-layer">
          <TooltipPrimitive.Popup data-slot="tooltip-content" className="k-tip">{label}</TooltipPrimitive.Popup>
        </TooltipPrimitive.Positioner>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}

// ---- Buttons -----------------------------------------------------------------------------------------------------------------------------------

export type ButtonVariant = 'default' | 'secondary' | 'ghost' | 'destructive' | 'link';
export type ButtonSize = 'xs' | 'sm' | 'default' | 'lg' | 'icon-xs' | 'icon-sm' | 'icon' | 'icon-lg';
export interface ButtonProps extends Omit<ComponentProps<'button'>, 'size'> { variant?: ButtonVariant; size?: ButtonSize }

export function Button({ variant = 'secondary', size = 'default', className, type = 'button', ...p }: ButtonProps) {
  return <button type={type} data-slot="button" data-variant={variant} data-size={size} className={cn('k-btn', className)} {...p} />;
}

/** Row / card / link-style press target (library rows, docs cards, saved programs, menu items, tabs-as-text). It is not a capsule: the feature
 *  supplies the layout and surface, the system supplies semantics and the interaction contract (focus ring, hover, press, disabled; see
 *  `.k-press` in material.css) so every such target responds the same way. */
export function Pressable({ className, type = 'button', ...p }: ComponentProps<'button'>) {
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

/** Icon-only button: 32 px on desktop, 44 px on touch (`icon` size), tooltip + accessible name always present. */
export function IconButton({ icon, label, tip, on, iconSize = 16, className, variant = 'ghost', side, noTip, size = 'icon', ...p }: IconButtonProps) {
  const btn = (
    <Button variant={variant} size={size} aria-label={label} aria-pressed={on === undefined ? undefined : on} data-on={on ? 'true' : undefined} className={cn('k-tb', className)} {...p}>
      <Icon name={icon} size={iconSize} />
    </Button>
  );
  return noTip ? btn : <Tip label={tip ?? label} side={side}>{btn}</Tip>;
}

// ---- Text entry --------------------------------------------------------------------------------------------------------------------------------

export type TextFieldProps = Omit<ComponentProps<'input'>, 'size'> & { invalid?: boolean; size?: 'sm' | 'default' };

/** The one single-line text field (text, number-as-text, password, expression…). 28 px on desktop, 44 px on touch. */
export function TextField({ invalid, size = 'sm', className, ...p }: TextFieldProps) {
  return <input data-slot="input" data-size={size} aria-invalid={invalid || p['aria-invalid']} className={cn('k-field', className)} {...p} />;
}

export type TextAreaProps = Omit<ComponentProps<'textarea'>, 'size'> & { invalid?: boolean; size?: 'sm' | 'default' };

/** The one multi-line field. */
export function TextArea({ invalid, size = 'sm', className, ...p }: TextAreaProps) {
  return <textarea data-slot="textarea" data-size={size} aria-invalid={invalid || p['aria-invalid']} className={cn('k-field', className)} {...p} />;
}

/** Search field: leading magnifier, trailing clear button. The icon sits in the field's optical centre (14 px box, 10 px inset). */
export function SearchField({ value, onValueChange, onClear, className, wrapClassName, ref, ...p }: Omit<TextFieldProps, 'value' | 'type'> & { value: string; onValueChange: (v: string) => void; onClear?: () => void; wrapClassName?: string }) {
  return (
    <div className={cn('k-search', wrapClassName)} data-slot="search-field">
      <Icon name="search" size={14} className="k-search-icon" />
      <TextField ref={ref} type="search" value={value} onChange={(e) => onValueChange(e.target.value)} className={className} {...p} />
      {value && (
        <IconButton icon="close" iconSize={12} size="icon-xs" label={tr('Clear search')} className="k-search-clear" onClick={() => { onValueChange(''); onClear?.(); }} />
      )}
    </div>
  );
}

// ---- Switch · checkbox · segmented ------------------------------------------------------------------------------------------------------------------

export function Switch({ checked, onChange, label, id, disabled, className }: { checked: boolean; onChange: (v: boolean) => void; label: string; id?: string; disabled?: boolean; className?: string }) {
  return (
    <SwitchPrimitive.Root id={id} data-slot="switch" checked={checked} onCheckedChange={(v) => onChange(!!v)} aria-label={label} disabled={disabled} className={cn('k-switch', className)}>
      <SwitchPrimitive.Thumb data-slot="switch-thumb" className="k-switch-thumb" />
    </SwitchPrimitive.Root>
  );
}

export function Checkbox({ checked, onChange, children, disabled, id, className, label }: { checked: boolean; onChange: (v: boolean) => void; children?: ReactNode; disabled?: boolean; id?: string; className?: string; label?: string }) {
  const uid = useId();
  const cid = id ?? uid;
  return (
    <span className={cn('k-check-row', className)}>
      <CheckboxPrimitive.Root id={cid} data-slot="checkbox" checked={checked} onCheckedChange={(v) => onChange(!!v)} disabled={disabled} aria-label={label} className="k-check">
        <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="k-check-mark"><Icon name="check" size={12} /></CheckboxPrimitive.Indicator>
      </CheckboxPrimitive.Root>
      {children !== undefined && <label htmlFor={cid} className="k-check-label">{children}</label>}
    </span>
  );
}

export interface Opt { value: string; label: string; disabled?: boolean }

/** Exclusive choice among a few short options, drawn as one segmented control. */
export function Segmented({ value, options, onChange, label, disabled, id, className }: { value: string; options: Opt[]; onChange: (v: string) => void; label: string; name?: string; disabled?: boolean; id?: string; className?: string }) {
  return (
    <ToggleGroupPrimitive id={id} data-slot="segmented" value={[value]} onValueChange={(v) => { const n = v[0]; if (n !== undefined && n !== value) onChange(n); }} aria-label={label} disabled={disabled} className={cn('k-seg', className)}>
      {options.map((o) => <TogglePrimitive key={o.value} data-slot="segment" value={o.value} disabled={o.disabled} title={o.label} className="k-seg-item">{o.label}</TogglePrimitive>)}
    </ToggleGroupPrimitive>
  );
}

// ---- Select ------------------------------------------------------------------------------------------------------------------------------------

export function Select({ value, options, onChange, id, label, disabled, className }: { value: string; options: Opt[]; onChange: (v: string) => void; id?: string; label?: string; disabled?: boolean; className?: string }) {
  const items = Object.fromEntries(options.map((o) => [o.value, o.label]));
  return (
    <SelectPrimitive.Root value={value} items={items} disabled={disabled} onValueChange={(v) => { if (v != null && v !== value) onChange(v as string); }}>
      <SelectPrimitive.Trigger id={id} data-slot="select-trigger" aria-label={label} className={cn('k-select', className)}>
        <SelectPrimitive.Value className="k-select-value" />
        <SelectPrimitive.Icon className="k-select-chev">
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d="M2 3.75 5 6.75l3-3" /></svg>
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Positioner className="k-layer" sideOffset={4} alignItemWithTrigger={false}>
          <SelectPrimitive.Popup data-slot="select-content" className="k-menu">
            <SelectPrimitive.List className="k-menu-list">
              {options.map((o) => (
                <SelectPrimitive.Item key={o.value} value={o.value} disabled={o.disabled} data-slot="select-item" className="k-menu-item">
                  <SelectPrimitive.ItemText className="k-menu-text">{o.label}</SelectPrimitive.ItemText>
                  <SelectPrimitive.ItemIndicator className="k-menu-mark"><Icon name="check" size={12} /></SelectPrimitive.ItemIndicator>
                </SelectPrimitive.Item>
              ))}
            </SelectPrimitive.List>
          </SelectPrimitive.Popup>
        </SelectPrimitive.Positioner>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

// ---- Slider ------------------------------------------------------------------------------------------------------------------------------------

export interface SliderProps {
  value: number; min: number; max: number; step?: number; onChange: (v: number) => void;
  label: string; valueText?: string; disabled?: boolean; id?: string; className?: string; onKeyDown?: React.KeyboardEventHandler<HTMLElement>;
}

export function Slider({ value, min, max, step = 1, onChange, label, valueText, disabled, id, className, onKeyDown }: SliderProps) {
  return (
    <SliderPrimitive.Root id={id} data-slot="slider" value={value} min={min} max={max} step={step} disabled={disabled} thumbAlignment="edge" onKeyDown={onKeyDown} className={cn('k-slider', className)}
      onValueChange={(v) => { const n = Array.isArray(v) ? v[0] : v; if (typeof n === 'number' && n !== value) onChange(n); }}>
      <SliderPrimitive.Control data-slot="slider-control" className="k-slider-control">
        <SliderPrimitive.Track data-slot="slider-track" className="k-slider-track">
          <SliderPrimitive.Indicator data-slot="slider-range" className="k-slider-range" />
        </SliderPrimitive.Track>
        <SliderPrimitive.Thumb data-slot="slider-thumb" aria-label={label} getAriaValueText={valueText ? () => valueText : undefined} className="k-slider-thumb" />
      </SliderPrimitive.Control>
    </SliderPrimitive.Root>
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
  return <div className="k-stepper" role="group" aria-label={tr('Step {label}', { label })}>{seg(-1, canDec)}{seg(1, canInc)}</div>;
}

// ---- File chooser ------------------------------------------------------------------------------------------------------------------------------

export function FilePick({ accept, onFile, id, label }: { accept?: string; onFile: (f: File) => void; id?: string; label?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [name, setName] = useState('');
  return (
    <div className="k-filepick">
      <Button id={id} size="sm" onClick={() => input.current?.click()}>{label ?? tr('Choose file…')}</Button>
      <span className="k-filepick-name" title={name}>{name || tr('No file chosen')}</span>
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
