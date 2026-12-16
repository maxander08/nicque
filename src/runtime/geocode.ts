// Browser side of the Map and the Globe: looks a place up with NMS (the Nicque Mapping System, src/nms) and hands core/geo.ts a Place. It registers
// itself as the runner when imported (see main.tsx), and runs every Map and Globe again when a lookup ends.
//
// NMS finds places and roads in OpenStreetMap data (Nominatim for the place, Overpass for the line of a road). Nominatim's usage policy asks for at
// most one request a second, which NMS keeps (nms/io.ts). A lookup that is replaced by a newer one while it waits (a name being typed into the
// inspector) is dropped before it is sent.
import { setPlaceRunner, subscribePlaces, type Place } from '../core/geo';
import { geocode } from '../nms/geocoder';
import { networkIo } from '../nms/io';
import { engine } from './session';
import { useStore } from '../state/store';

const SETTLE = 650;
let seq = 0;
/** Lookups still waiting to be sent. A newer one for text that continues (or shortens) an older one replaces it: that is somebody typing. */
const waiting = new Map<number, { q: string; dead: boolean }>();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const io = networkIo();

async function lookup(q: string, lang: string): Promise<Place | null> {
  const mine = ++seq;
  const low = q.toLowerCase();
  for (const w of waiting.values()) if (low.startsWith(w.q) || w.q.startsWith(low)) w.dead = true;
  const me = { q: low, dead: false };
  waiting.set(mine, me);
  await sleep(SETTLE);
  waiting.delete(mine);
  if (me.dead) throw new Error('superseded');
  const l = lang === 'zh-Hans' || lang === 'zh-Hant' ? lang : 'en';
  return geocode(q, l, io);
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
