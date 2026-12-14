// Appearance: the ONE source of truth for the global interface setting.
//
//   reduceMotion  Reduce Motion (default off). The effective policy is  user setting OR the operating system's
//                 prefers-reduced-motion, so either source can ask for less motion.
//
// How it propagates (nothing else may keep a copy of this value):
//   1. <html data-motion="full|reduced"> + the `rm` class: read by kit.css / material.css / index.css, so every portal (dialogs,
//      menus, tooltips) and every component mounted later inherits it without prop drilling.
//   2. motion.ts (`isReducedMotion`, `tween`): the JavaScript animation paths (camera, settling, counters).
//   3. MotionConfig (the `motion` package): every spring / layout animation made with it.
// The setting persists through the existing settings store (`ns:settings`); index.html applies it before first paint.
// (The retired translucent-material switch no longer exists; a leftover `glass` key in a saved record is ignored by sanitizeSettings.)
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { useStore } from '../state/store';
import { setReducedMotion } from './motion';

const QUERY = '(prefers-reduced-motion: reduce)';

const subscribeSystem = (cb: () => void) => {
  const mq = typeof matchMedia === 'function' ? matchMedia(QUERY) : null;
  mq?.addEventListener?.('change', cb);
  return () => mq?.removeEventListener?.('change', cb);
};
const systemSnapshot = () => (typeof matchMedia === 'function' ? matchMedia(QUERY).matches : false);

/** Does the operating system ask for reduced motion? Live. */
export const useSystemReducedMotion = () => useSyncExternalStore(subscribeSystem, systemSnapshot, () => false);

/** Effective policy: the user's switch or the system preference. */
export const effectiveReducedMotion = (reduceMotion: boolean, system = systemSnapshot()) => reduceMotion || system;

/** Write the setting onto the document element (the CSS side of the system). Safe to call repeatedly. */
export function applyAppearance(a: { reduceMotion: boolean }, system = systemSnapshot()) {
  const reduced = effectiveReducedMotion(a.reduceMotion, system);
  document.documentElement.dataset.motion = reduced ? 'reduced' : 'full';
  setReducedMotion(reduced);
}

/** The effective values for components that need them in JavaScript. */
export function useAppearance() {
  const reduceMotion = useStore((s) => s.settings.reduceMotion);
  const system = useSystemReducedMotion();
  return { reduceMotion, systemReduced: system, reducedMotion: reduceMotion || system };
}

/** Wraps the app once, at the root. Portals inherit through the document attributes. */
export function AppearanceRoot({ children }: { children: ReactNode }) {
  const { reduceMotion, reducedMotion } = useAppearance();
  // Layout effect: the attributes change before the browser paints the new state, so nothing flashes in the old state.
  useLayoutEffect(() => { applyAppearance({ reduceMotion }); }, [reduceMotion, reducedMotion]);
  return <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>{children}</MotionConfig>;
}
