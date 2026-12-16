// NMS — the network side of the geocoder: Nominatim (one request a second, as its usage policy asks) and Overpass (see overpass.ts).
import { overpass } from './overpass';
import type { Hit, NmsIo } from './geocoder';
import type { NameLang } from './names';

const GAP = 1100;
let last = 0;
let chain: Promise<unknown> = Promise.resolve();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const ACCEPT: Record<NameLang, string> = { en: 'en', 'zh-Hans': 'zh-Hans,zh', 'zh-Hant': 'zh-Hant,zh' };

/** The NMS connection to the world: Nominatim finds a place, Overpass brings the geometry of a road. */
export function networkIo(headers: Record<string, string> = {}): NmsIo {
  return {
    nominatim(q, lang, o) {
      const turn = chain.then(async () => {
        const wait = last + GAP - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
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
        const wait = last + GAP - Date.now();
        if (wait > 0) await sleep(wait);
        last = Date.now();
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
    overpass: (ql) => overpass(ql, undefined, headers),
  };
}
