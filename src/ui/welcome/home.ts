// Whether the welcome / program manager is showing instead of the workspace. Tiny external store (no new state library).
import { useSyncExternalStore } from 'react';

const skip = typeof location !== 'undefined' && new URLSearchParams(location.search).has('ws');
let home = !skip;
const subs = new Set<() => void>();
const set = (v: boolean) => { if (home !== v) { home = v; subs.forEach((f) => f()); } };

export const enterWorkspace = () => set(false);
export const goHome = () => set(true);
export const isHome = () => home;
export const useHome = () => useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => home);
