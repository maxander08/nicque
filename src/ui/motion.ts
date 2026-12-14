// Central motion system. CSS mirrors these tokens as custom properties (see index.css).
export const motion = {
  instant: 80, // press feedback, selection
  micro: 140, // toggles, hover, menu open
  panel: 240, // inspector / library open & close
  settle: 140, // module settling onto the grid
  camera: 360, // focus / fit
  signal: 560, // wire flash decay
  major: 420, // dialogs
  ease: {
    out: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    inOut: 'cubic-bezier(0.4, 0, 0.2, 1)',
    in: 'cubic-bezier(0.4, 0, 1, 1)',
  },
} as const;

export const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
export const easeInOutCubic = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

let reduced = false;
export function setReducedMotion(v: boolean) {
  reduced = v;
  document.documentElement.classList.toggle('rm', v);
}
export const isReducedMotion = () => reduced;

/** Frame-synchronised tween. Returns a cancel function. Duration 0 under reduced motion. */
export function tween(duration: number, onFrame: (t: number) => void, ease: (t: number) => number = easeOutCubic, onDone?: () => void): () => void {
  if (reduced || duration <= 0) {
    onFrame(1);
    onDone?.();
    return () => {};
  }
  let raf = 0;
  const t0 = performance.now();
  const loop = (now: number) => {
    const t = Math.min(1, (now - t0) / duration);
    onFrame(ease(t));
    if (t < 1) raf = requestAnimationFrame(loop);
    else onDone?.();
  };
  raf = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(raf);
}

/** Motion contract of every canonical component (src/ui/kit/kit.tsx). `canonical-ui.contract.test.ts` requires one entry per export, so a new
 *  component cannot ship without a deliberate motion specification. Every row is subject to Reduce Motion (appearance.tsx). */
export const MOTION_CONTRACT: Record<string, { normal: string; reduced: string }> = {
  Tip: { normal: 'no open delay; 100 ms opacity fade; no flicker between neighbouring triggers', reduced: 'appears and disappears at once' },
  Button: { normal: 'hover / press change colour in 140 ms (ease-out); no scale; focus ring instant', reduced: 'colour and focus change at once' },
  Pressable: { normal: 'hover/press background 140 ms; focus ring instant', reduced: 'background changes at once' },
  IconButton: { normal: 'as Button, plus tooltip', reduced: 'as Button' },
  TextField: { normal: 'border and ring 180 ms on focus and validation; typing and caret never animate', reduced: 'border and ring change at once' },
  TextArea: { normal: 'as TextField', reduced: 'as TextField' },
  SearchField: { normal: 'as TextField; clear button appears with the value', reduced: 'as TextField' },
  Switch: { normal: 'track colour and thumb travel together in 140 ms ease-out, no overshoot', reduced: 'thumb jumps; state shown by position and colour' },
  Checkbox: { normal: 'fill changes in 140 ms; the tick appears with the fill', reduced: 'fill and tick change at once' },
  Segmented: { normal: 'selected segment fill 140 ms, no content movement', reduced: 'fill changes at once' },
  Select: { normal: 'menu fades 120 ms and rises 2 px from its anchor; origin-aware', reduced: 'menu appears at once, still anchored' },
  Slider: { normal: 'thumb follows the pointer 1:1 with no easing', reduced: 'identical: direct manipulation is never delayed' },
  Stepper: { normal: 'value changes on press; hold repeats after 420 ms then every 70 ms', reduced: 'identical: direct manipulation is never delayed' },
  FilePick: { normal: 'button feedback only', reduced: 'button feedback only' },
  Combo: { normal: 'list fades in 140 ms from the field', reduced: 'list appears at once' },
};
