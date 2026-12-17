// NMS — the switch for the online map services. Everything NMS fetches from outside the app goes through here first:
//   OpenFreeMap (the vector tiles), Nominatim (the look-up of a place), Overpass (roads, metro lines), the satellite and terrain imagery,
//   and Google Fonts (the faces of the scripts that are not bundled).
// The setting "Show online map services" (Workspace settings) sets it; while it is off nothing is sent to any of them, and the map is the
// program's own baked base, drawn with the bundled typefaces (Instrument Sans, Noto Sans SC / TC) and the system's sans-serif.
// It lives here, and not in the store, so that the NMS modules stay free of the app's state.

let on = true;
const subs = new Set<() => void>();

/** May the maps talk to the online services? */
export const onlineServices = (): boolean => on;

/** Sets the switch (the store does, from the setting). Everyone who asked to be told is told when it changed. */
export function setOnlineServices(v: boolean): void {
  if (v === on) return;
  on = v;
  subs.forEach((f) => f());
}

/** Asks to be told when the switch changes. Answers the function that stops asking. */
export const onOnlineChange = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };

/** What a look-up throws while the online services are off. The place runner (core/geo.ts) recognises it by its name. */
export class OfflineError extends Error {
  constructor() { super('Online map services are off'); this.name = 'OfflineError'; }
}
