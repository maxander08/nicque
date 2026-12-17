// Browser side of the Map and the Globe: looks a place up with NMS (the Nicque Mapping System, src/nms) and hands core/geo.ts a Place. It registers
// itself as the runner when imported (see main.tsx), and runs every Map and Globe again when a lookup ends.
//
// NMS finds places and roads in OpenStreetMap data (Nominatim for the place, Overpass for the line of a road). Nominatim's usage policy asks for at
// most one request a second, which NMS keeps (nms/io.ts). A lookup that is replaced by a newer one while it waits (a name being typed into the
// inspector) is dropped before it is sent.
import { retryFailedPlaces, setPlaceRunner, subscribePlaces, upgradePlace, type Place } from '../core/geo';
import { OfflineError, onOnlineChange, onlineServices } from '../nms/online';
type Io = import('../nms/geocoder').NmsIo;
import { engine } from './session';
import { useStore } from '../state/store';

const SETTLE = 650;
let seq = 0;
/** Lookups still waiting to be sent. A newer one for text that continues (or shortens) an older one replaces it: that is somebody typing. */
const waiting = new Map<number, { q: string; dead: boolean }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// NMS itself (the geocoder, the Overpass client, the road and metro-line logic) is loaded the first time a place is looked up, not with the page.
let nms: Promise<{ geocode: typeof import('../nms/geocoder').geocode; io: Io }> | null = null;
const loadNms = () => (nms ??= Promise.all([import('../nms/geocoder'), import('../nms/io')]).then(([g, i]) => ({ geocode: g.geocode, io: i.networkIo() })).catch((e) => { nms = null; throw e; }));

async function lookup(q: string, lang: string): Promise<Place | null> {
  const mine = ++seq;
  const low = q.toLowerCase();
  for (const w of waiting.values()) if (low.startsWith(w.q) || w.q.startsWith(low)) w.dead = true;
  const me = { q: low, dead: false };
  waiting.set(mine, me);
  await sleep(SETTLE);
  waiting.delete(mine);
  if (me.dead) throw new Error('superseded');
  if (!onlineServices()) throw new OfflineError(); // nothing is sent while “Show online map services” is off
  const l = lang === 'zh-Hans' || lang === 'zh-Hant' ? lang : 'en';
  const { geocode, io } = await loadNms();
  // The place is drawn with the outline the search found; the fuller one replaces it when it arrives (upgradePlace), so the border is on the map as soon as the name is.
  return geocode(q, l, io, (p) => upgradePlace(q, lang, p));
}

setPlaceRunner(lookup);

/** A finished lookup runs every Map and Globe again: the ones that asked now get their answer. */
subscribePlaces(() => {
  for (const n of engine.nodes.values()) if (n.type === 'map' || n.type === 'globe') engine.inject(n.id, {});
});

/** A new interface language asks for the names in that language: run them again. */
useStore.subscribe((s, p) => {
  if (s.settings.language !== p.settings.language) queueMicrotask(() => { for (const n of engine.nodes.values()) if (n.type === 'map' || n.type === 'globe') engine.inject(n.id, {}); });
});

/** “Show online map services” changes: lookups that failed are forgotten, and every Map and Globe runs again (a place the program knows is shown at once, any other is looked up now, or says why it cannot be). */
onOnlineChange(() => {
  if (onlineServices()) retryFailedPlaces();
  queueMicrotask(() => { for (const n of engine.nodes.values()) if (n.type === 'map' || n.type === 'globe') engine.inject(n.id, {}); });
});
