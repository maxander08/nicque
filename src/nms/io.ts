// NMS — the network side of the geocoder: Nominatim (one request a second, as its usage policy asks) and Overpass (see overpass.ts).
// Nothing is sent while the setting “Show online map services” is off (online.ts).
import { overpass } from './overpass';
import { OfflineError, onlineServices } from './online';
import type { Hit, NmsIo } from './geocoder';
import type { NameLang } from './names';

/**
 * Nominatim's usage policy (https://operations.osmfoundation.org/policies/nominatim/) allows an absolute maximum of one request per second. Every Nominatim request of the
 * app, `search` and `lookup` alike, goes through ONE chain and waits here until at least GAP has passed since the START of the one before it (a request that fails, or times
 * out, counts: it was sent). The margin over a second is for clocks and timers that fire a little early.
 */
export const NOMINATIM_GAP = 1100;
let last = 0;
let chain: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Waits for this request's turn in the one-a-second rhythm, and takes it. Only ever called from inside the chain, so two requests can never wait at once. */
async function paced(): Promise<void> {
  const wait = last + NOMINATIM_GAP - Date.now();
  if (wait > 0) await sleep(wait);
  last = Date.now();
}
/** Forgets the rhythm (used by tests). */
export const resetNominatimPace = () => { last = 0; chain = Promise.resolve(); };

const ACCEPT: Record<NameLang, string> = { en: 'en', 'zh-Hans': 'zh-Hans,zh', 'zh-Hant': 'zh-Hant,zh' };

/** The NMS connection to the world: Nominatim finds a place, Overpass brings the geometry of a road. */
export function networkIo(headers: Record<string, string> = {}): NmsIo {
  return {
    nominatim(q, lang, o) {
      const turn = chain.then(async () => {
        if (!onlineServices()) throw new OfflineError();
        await paced();
        const p = new URLSearchParams({ format: 'jsonv2', limit: String(o?.limit ?? 1), namedetails: '1', 'accept-language': ACCEPT[lang], q });
        if (o?.polygon) { p.set('polygon_geojson', '1'); p.set('polygon_threshold', '0.0003'); }
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 12000);
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/search?${p}`, { signal: ctl.signal, headers: { Accept: 'application/json', ...headers } });
          if (!r.ok) throw new Error(`Nominatim answered ${r.status}`);
          return (await r.json()) as Hit[];
        } finally { clearTimeout(timer); }
      });
      chain = turn.catch(() => undefined);
      return turn;
    },
    lookup(osmType, osmId, lang) {
      const prefix = osmType === 'relation' ? 'R' : osmType === 'way' ? 'W' : 'N';
      const turn = chain.then(async () => {
        if (!onlineServices()) throw new OfflineError();
        await paced();
        const p = new URLSearchParams({ format: 'jsonv2', osm_ids: `${prefix}${osmId}`, polygon_geojson: '1', polygon_threshold: '0', 'accept-language': ACCEPT[lang] });
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 15000);
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/lookup?${p}`, { signal: ctl.signal, headers: { Accept: 'application/json', ...headers } });
          if (!r.ok) throw new Error(`Nominatim answered ${r.status}`);
          return (await r.json()) as Hit[];
        } finally { clearTimeout(timer); }
      });
      chain = turn.catch(() => undefined);
      return turn;
    },
    overpass: (ql, o) => overpass(ql, undefined, headers, o),
  };
}
