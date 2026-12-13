// Appearance: the ONE source of truth for the two global interface settings.
//
//   glass         Liquid Glass material on / off (default on). Off swaps every canonical component to an opaque graphite material
//                 that keeps the same geometry, hierarchy, icon alignment and motion. It never restores legacy or browser controls.
//   reduceMotion  Reduce Motion (default off). The effective policy is  user setting OR the operating system's
//                 prefers-reduced-motion, so either source can ask for less motion.
//
// How it propagates (nothing else may keep a copy of these values):
//   1. <html data-glass="on|off" data-motion="full|reduced"> + the `rm` class: read by material.css, so every portal (dialogs,
//      menus, tooltips) and every component mounted later inherits it without prop drilling.
//   2. React contexts of the Liquid Glass library (material + motion), so the library's own refraction, springs and CSS
//      transitions follow the same switch.
//   3. motion.ts (`isReducedMotion`, `tween`): the JavaScript animation paths (camera, settling, counters).
//   4. MotionConfig (the `motion` package): every spring / layout animation made with it.
// The settings persist through the existing settings store (`ns:settings`); index.html applies them before first paint.
import { useEffect, useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import { MotionConfig } from 'motion/react';
import { LiquidGlassProvider } from '@/components/ui/liquid-glass-provider';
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

/** Write the two settings onto the document element (the CSS side of the system). Safe to call repeatedly. */
export function applyAppearance(a: { glass: boolean; reduceMotion: boolean }, system = systemSnapshot()) {
  const root = document.documentElement;
  const reduced = effectiveReducedMotion(a.reduceMotion, system);
  root.dataset.glass = a.glass ? 'on' : 'off';
  root.dataset.motion = reduced ? 'reduced' : 'full';
  setReducedMotion(reduced);
}

/** The effective values for components that need them in JavaScript. */
export function useAppearance() {
  const glass = useStore((s) => s.settings.glass);
  const reduceMotion = useStore((s) => s.settings.reduceMotion);
  const system = useSystemReducedMotion();
  return { glass, reduceMotion, systemReduced: system, reducedMotion: reduceMotion || system };
}

/** Wraps the app once, at the root. Portals inherit through React context and through the document attributes. */
export function AppearanceRoot({ children }: { children: ReactNode }) {
  const { glass, reduceMotion, reducedMotion } = useAppearance();
  // Layout effect: the attributes change before the browser paints the new state, so nothing flashes in the old material.
  useLayoutEffect(() => { applyAppearance({ glass, reduceMotion }); }, [glass, reduceMotion, reducedMotion]);
  useEffect(() => () => { document.documentElement.removeAttribute('data-glass'); }, []);
  return (
    <LiquidGlassProvider defaultTint="regular" accent="#e4e4e4" storageKey={false} glass={glass} disableMotion={reducedMotion}>
      <MotionConfig reducedMotion={reducedMotion ? 'always' : 'user'}>{children}</MotionConfig>
    </LiquidGlassProvider>
  );
}
