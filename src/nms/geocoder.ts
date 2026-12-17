// NMS — the geocoder. Turns what a person typed into a Place, and for a road finds every stretch of it in OpenStreetMap's data:
//   “Zhongxiao E Rd, Taipei”, “台北市忠孝東路” and “台北市忠孝东路” are the same road: every way called 忠孝東路 (Zhongxiao East Road), whatever
//   its section, and not 忠孝西路 (Zhongxiao West Road). “Zhongxiao E Rd Sec 3” or “忠孝東路三段” is only section 3, and “忠孝東路四段181巷” only that lane.
// The pieces that need the network (Nominatim to find the place a road is in, Overpass for its geometry) come in through `NmsIo`, so the logic
// can be tested with recorded answers.
import { readOutline, type BBox, type Place, type Ring } from '../core/geo';
import { allNames, baseSet, expandBases, normTags, overpassPattern, parseStreetQuery, pickName, roadKey, wayMatches, type NameLang, type RoadTarget, type StreetQuery, type Tags } from './names';
import { hasCJK, toHans, toHant } from './script';
import { geometryCheck, type OvElement, type OvOptions, type OvResult } from './overpass';
import { resolveSpecial } from './special';

export interface Hit {
  osm_type?: string; osm_id?: number; name?: string; display_name?: string; lat: string; lon: string; boundingbox?: string[];
  addresstype?: string; type?: string; class?: string; category?: string; geojson?: unknown; namedetails?: Tags;
}

export interface NmsIo {
  /** Nominatim search. `q` is the text; the other parameters are added by the geocoder. */
  nominatim(q: string, lang: NameLang, o?: { polygon?: boolean; limit?: number }): Promise<Hit[]>;
  /** One OpenStreetMap object by id, with its outline in full detail (Nominatim's lookup). Optional: without it the outline of the search is used. */
  lookup?(osmType: string, osmId: number, lang: NameLang): Promise<Hit[]>;
  /** Runs an Overpass query. `o.check` / `o.confirmEmpty` are how the answer is judged (see overpass.ts); an implementation that has no servers to rotate through may ignore them. */
  overpass(ql: string, o?: OvOptions): Promise<OvResult>;
}

const bboxOf = (h: Hit, lat: number, lon: number): BBox => h.boundingbox?.length === 4
  ? [Number(h.boundingbox[0]), Number(h.boundingbox[2]), Number(h.boundingbox[1]), Number(h.boundingbox[3])]
  : [lat - 0.01, lon - 0.01, lat + 0.01, lon + 0.01];

/** The queries to try for one text: as typed, then in the other Chinese script (Nominatim matches a name in the script it holds). */
export function variants(q: string): string[] {
  if (!hasCJK(q)) return [q];
  const out = [q, toHant(q), toHans(q)];
  return out.filter((v, i) => out.indexOf(v) === i);
}

async function search(io: NmsIo, q: string, lang: NameLang, o?: { polygon?: boolean; limit?: number }): Promise<Hit[]> {
  for (const v of variants(q)) {
    const r = await io.nominatim(v, lang, o);
    if (r.length) return r;
  }
  return [];
}

/** Nominatim's name details leave the “name:” off every key but “name”: de → name:de, but alt_name:de stays. */
const hitTags = (t: Tags): Tags => Object.fromEntries(Object.entries(t).map(([k, v]) => [/^(?:name|alt_name|official_name|old_name|short_name|loc_name|int_name)(?::|$)/.test(k) ? k : 'name:' + k, v]));

/** The name of a hit in a language: its name details first, then the name it was answered with. */
export function hitName(h: Hit, lang: NameLang): string {
  const t = h.namedetails;
  if (t && Object.keys(t).length) {
    const n = pickName(normTags(hitTags(t)), lang);
    if (n) return n;
  }
  return h.name || (h.display_name ?? '').split(',')[0].trim();
}

// ---- roads -------------------------------------------------------------------------------------------------------------------------

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
/** The name keys searched on the server: each one is looked up on its own, which is much faster there than one pattern over every key. */
const NAME_KEYS = ['name', 'name:en', 'name:zh', 'name:zh-Hant', 'name:zh-Hans', 'alt_name', 'official_name', 'int_name'];

/** A road answer that has ways without their geometry is a mirror that did not run `out geom` properly: the next one is asked. (A road that is not there is an empty answer, and is believed.) */
const ROAD_CHECK: OvOptions = { check: geometryCheck };

/** The Overpass query for every way that may be the road. */
export function roadQuery(pattern: string, region: { area: number } | { bbox: BBox }): string {
  const where = 'area' in region ? '(area.a)' : `(${region.bbox.map((v) => v.toFixed(5)).join(',')})`;
  const head = 'area' in region ? `area(id:${region.area})->.a;` : '';
  return `[out:json][timeout:60];${head}(${NAME_KEYS.map((k) => `way["highway"]["${k}"~"${esc(pattern)}",i]${where};`).join('')});out geom;`;
}

const areaId = (h: Hit): number | null => {
  const id = Number(h.osm_id);
  if (!id) return null;
  if (h.osm_type === 'relation') return 3600000000 + id;
  if (h.osm_type === 'way') return 2400000000 + id;
  return null;
};

const dist = (a: [number, number], b: [number, number]) => {
  const dx = (a[0] - b[0]) * Math.cos(((a[1] + b[1]) / 2) * Math.PI / 180) * 111320, dy = (a[1] - b[1]) * 110540;
  return Math.hypot(dx, dy);
};

/** Keeps the ways that join (within `gap` metres) the ways nearest to the seed point: a road in this city, not one of the same name elsewhere. */
export function connected(ways: { pts: [number, number][] }[], seed: [number, number], gap = 350): number[] {
  if (!ways.length) return [];
  let start = 0, best = Infinity;
  ways.forEach((w, i) => { for (const p of w.pts) { const d = dist(p, seed); if (d < best) { best = d; start = i; } } });
  const ends = ways.map((w) => [w.pts[0], w.pts[w.pts.length - 1]] as [number, number][]);
  const bb = ways.map((w) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of w.pts) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return [x0, y0, x1, y1]; });
  const pad = (gap / 111320) * 1.5;
  const seen = new Set<number>([start]);
  const todo = [start];
  while (todo.length) {
    const a = todo.pop()!;
    for (let b = 0; b < ways.length; b++) {
      if (seen.has(b)) continue;
      if (bb[b][0] > bb[a][2] + pad || bb[b][2] < bb[a][0] - pad || bb[b][1] > bb[a][3] + pad || bb[b][3] < bb[a][1] - pad) continue;
      let near = false;
      for (const ea of ends[a]) { for (const eb of ends[b]) if (dist(ea, eb) <= gap) { near = true; break; } if (near) break; }
      if (!near) for (const p of ways[b].pts) { for (const ea of ends[a]) if (dist(ea, p) <= 25) { near = true; break; } if (near) break; }
      if (!near) for (const p of ways[a].pts) { for (const eb of ends[b]) if (dist(eb, p) <= 25) { near = true; break; } if (near) break; }
      if (near) { seen.add(b); todo.push(b); }
    }
  }
  return [...seen];
}

interface Way { tags: Tags; pts: [number, number][] }
/**
 * The ways of a road that were found, kept under every name the road is known by (in either script, in English and in the local language), so that the same road asked for in
 * another way is not looked for again, and is exactly the same road. Keyed by the place it is in, its name and its section and lane.
 */
const roadCache = new Map<string, Way[]>();
const cacheKeys = (region: string, bases: Iterable<string>, section: number | null, tail: string) => {
  const out = new Set<string>();
  for (const b of bases) { out.add(`${region}|${b}|${section}|${tail}`); if (hasCJK(b)) { out.add(`${region}|${toHans(b)}|${section}|${tail}`); out.add(`${region}|${toHant(b)}|${section}|${tail}`); } }
  return out;
};
const regionKey = (ctx: Hit | null, seed: Hit | null) => ctx ? `${ctx.osm_type}${ctx.osm_id}` : seed ? `near:${Number(seed.lat).toFixed(1)},${Number(seed.lon).toFixed(1)}` : 'none';
/** What is known of a road when its ways cannot be had: the spot where it was found. */
function pointOfRoad(raw: string, sq: StreetQuery, lang: NameLang, seed: Hit, ctxHit: Hit | null): Place {
  const lat = Number(seed.lat), lon = Number(seed.lon);
  const name = hitName(seed, lang) || sq.road;
  const ctxName = ctxHit ? hitName(ctxHit, lang) : '';
  const label = ctxName ? (lang === 'en' ? `${name}, ${ctxName}` : `${ctxName}${name}`) : name;
  return { query: raw, name, label, lat, lon, bbox: bboxOf(seed, lat, lon), kind: 'road', source: 'osm' };
}

/** “忠孝東路三段” → “忠孝東路”, “Section 3, Zhongxiao East Road” → “Zhongxiao East Road”. */
export function stripSection(name: string): string {
  return name
    .replace(/第?\s*[零〇一二三四五六七八九十百兩两\d]+\s*段/g, '')
    .replace(/\b(?:section|sec)\.?\s*\d+\s*,?\s*/gi, '')
    .replace(/,\s*$/, '').trim();
}

const asRoadName = (tags: Tags, lang: NameLang, whole: boolean) => {
  const n = pickName(tags, lang);
  return whole ? stripSection(n) || n : n;
};

/**
 * Finds a road. Returns null when the text is not a road, or when no stretch of it can be found (the caller then shows the place Nominatim
 * found, as a point). Throws when the network fails.
 */
export async function resolveRoad(raw: string, lang: NameLang, io: NmsIo, sq: StreetQuery | null = parseStreetQuery(raw)): Promise<Place | null> {
  if (!sq || sq.number) return null;
  // 1. the place the road is in
  let ctxHit: Hit | null = null;
  if (sq.context) ctxHit = (await search(io, sq.context, lang, { limit: 1 }))[0] ?? null;
  // 2. a hit for the road itself: its names in every language, and where it is
  const seeds = await search(io, sq.context ? `${sq.road}, ${sq.context}` : sq.road, lang, { limit: 5 });
  const seed = seeds.find((h) => (h.class ?? h.category) === 'highway') ?? null;
  const target: RoadTarget = { bases: expandBases([sq.key.base]), section: sq.key.section, tail: sq.key.tail };
  if (seed?.namedetails) {
    const names = allNames(normTags(hitTags(seed.namedetails)));
    const bases = baseSet(names);
    // the hit is trusted for its names only when it is called what was asked for (in some language)
    if (bases.has(sq.key.base) || [...bases].some((b) => roadKey(b).base === sq.key.base)) for (const b of bases) target.bases.add(b);
  }
  // 3. the ways
  target.bases = expandBases(target.bases);
  const pattern = overpassPattern(target.bases, sq.road);
  let region: { area: number } | { bbox: BBox } | null = null;
  const area = ctxHit ? areaId(ctxHit) : null;
  if (area !== null) region = { area };
  else if (ctxHit) { const b = bboxOf(ctxHit, Number(ctxHit.lat), Number(ctxHit.lon)); region = { bbox: [b[0] - 0.02, b[1] - 0.02, b[2] + 0.02, b[3] + 0.02] }; }
  else if (seed) { const la = Number(seed.lat), lo = Number(seed.lon), dl = 0.3 / Math.max(0.2, Math.cos(la * Math.PI / 180)); region = { bbox: [la - 0.3, lo - dl, la + 0.3, lo + dl] }; }
  if (!region) return null;
  const rkey = regionKey(ctxHit, seed);
  let ways: Way[] | undefined;
  for (const k of cacheKeys(rkey, target.bases, target.section, target.tail)) { ways = roadCache.get(k); if (ways) break; }
  if (!ways) {
    try {
      let result = await io.overpass(roadQuery(pattern, region), ROAD_CHECK);
      ways = pickWays(result.elements, target);
      // The context may be a city whose area does not contain the road (or is not a relation): look around the road's hit instead.
      if (!ways.length && seed && 'area' in region) {
        const la = Number(seed.lat), lo = Number(seed.lon), dl = 0.3 / Math.max(0.2, Math.cos(la * Math.PI / 180));
        result = await io.overpass(roadQuery(pattern, { bbox: [la - 0.3, lo - dl, la + 0.3, lo + dl] }), ROAD_CHECK);
        ways = pickWays(result.elements, target);
      }
    } catch (e) {
      // the servers did not answer: the road is where it was found, as a point (never some other place of the same words)
      if (seed) return pointOfRoad(raw, sq, lang, seed, ctxHit);
      throw e;
    }
    if (!ways.length) return seed ? pointOfRoad(raw, sq, lang, seed, ctxHit) : null;
    // Without a place to keep to, only the road that joins the hit is meant (a road of the same name in another city is another road).
    if (!ctxHit && seed) {
      const keep = connected(ways, [Number(seed.lon), Number(seed.lat)]);
      ways = keep.map((i) => ways![i]);
    } else if (ctxHit && ways.length > 1) {
      // inside a big context there may be several roads of the same name: keep those near the biggest group
      const centre: [number, number] = seed ? [Number(seed.lon), Number(seed.lat)] : [Number(ctxHit.lon), Number(ctxHit.lat)];
      if (seed && !('area' in region)) ways = connected(ways, centre).map((i) => ways![i]);
    }
    for (const k of cacheKeys(rkey, target.bases, target.section, target.tail)) roadCache.set(k, ways);
    if (roadCache.size > 400) roadCache.delete(roadCache.keys().next().value as string);
  }
  return placeOfRoad(raw, sq, lang, ways, ctxHit);
}

function pickWays(els: OvElement[], target: RoadTarget): Way[] {
  const out: Way[] = [];
  for (const e of els) {
    if (e.type !== 'way' || !e.geometry || e.geometry.length < 2 || !e.tags) continue;
    if (!wayMatches(e.tags, target)) continue;
    out.push({ tags: e.tags, pts: e.geometry.map((g) => [g.lon, g.lat] as [number, number]) });
  }
  return out;
}

function placeOfRoad(raw: string, sq: StreetQuery, lang: NameLang, ways: Way[], ctxHit: Hit | null): Place {
  const lines: Ring[] = ways.map((w) => w.pts);
  let s = 90, w = 180, n = -90, e = -180;
  for (const l of lines) for (const [x, y] of l) { if (y < s) s = y; if (y > n) n = y; if (x < w) w = x; if (x > e) e = x; }
  // the point of the road nearest to the middle of it
  const mid: [number, number] = [(w + e) / 2, (s + n) / 2];
  let at = lines[0][0], best = Infinity;
  for (const l of lines) for (const p of l) { const d = dist(p, mid); if (d < best) { best = d; at = p; } }
  const whole = sq.key.section === null && !sq.key.tail;
  // the name: the way that is called what was asked for, written in the language
  const first = ways[0].tags;
  const name = asRoadName(first, lang, whole) || sq.road;
  const ctxName = ctxHit ? hitName(ctxHit, lang) : '';
  const label = ctxName ? (lang === 'en' ? `${name}, ${ctxName}` : `${ctxName}${name}`) : name;
  return { query: raw, name, label, lat: at[1], lon: at[0], bbox: [s, w, n, e], kind: sq.key.tail ? 'lane' : sq.key.section !== null ? 'road section' : 'road', lines, source: 'osm' };
}

// ---- other places -------------------------------------------------------------------------------------------------------------------

/** A district, a city, a province, a landmark, an address: the first hit of Nominatim, with its outline when it is an area. */
export async function resolvePlace(raw: string, lang: NameLang, io: NmsIo, onUpgrade?: (p: Place) => void): Promise<Place | null> {
  const hits = await search(io, raw, lang, { polygon: true, limit: 1 });
  const h = hits[0];
  if (!h) return null;
  const lat = Number(h.lat), lon = Number(h.lon);
  const base = bboxOf(h, lat, lon);
  const cat = h.category ?? h.class;
  const parts = (h.display_name ?? '').split(',').map((x) => x.trim()).filter(Boolean);
  const pick = (x: string) => { const p = x.split('/').map((y) => y.trim()).filter(Boolean); return lang === 'zh-Hant' && p.length > 1 ? p[p.length - 1] : p[0] ?? x; };
  const name = pick(hitName(h, lang) || parts[0] || raw);
  const country = parts.length > 1 ? pick(parts[parts.length - 1]) : '';
  const label = country && country !== name ? `${name}, ${country}` : name;
  const kind = h.addresstype || h.type || 'place';
  const build = (o: { rings: Ring[]; main: BBox } | null): Place => ({ query: raw, name, label, lat, lon, bbox: o ? o.main : base, kind, outline: o?.rings, admin: o && (cat === 'boundary' || cat === 'place') ? true : undefined, source: 'osm' });
  let o = readOutline(h.geojson);
  // A search answers with a simplified outline. The outline of a district, a city or a small province is asked for again at full detail, so that its border keeps its shape
  // however far the map is zoomed in. The map does not wait for it: the simplified border is on the screen with the place as soon as it is found, and the fuller one replaces
  // it when it arrives (upgradePlace in core/geo.ts) — the border of a typed name is drawn as soon as the name is found.
  if (o && io.lookup && h.osm_id && h.osm_type && Math.max(o.main[2] - o.main[0], o.main[3] - o.main[1]) <= 1.5) {
    const simplified = o;
    const detail = async () => {
      try {
        const full = readOutline((await io.lookup!(h.osm_type!, Number(h.osm_id), lang))[0]?.geojson);
        if (full && full.rings.reduce((n, r) => n + r.length, 0) > simplified.rings.reduce((n, r) => n + r.length, 0)) return full;
      } catch { /* the simplified outline stays */ }
      return null;
    };
    if (onUpgrade) {
      const first = build(simplified);
      void detail().then((full) => { if (full) onUpgrade(build(full)); });
      return first;
    }
    const full = await detail();
    if (full) o = full;
  }
  return build(o);
}

/** Looks a text up: a road when it is one, otherwise a place. A road that cannot be found falls back to the place Nominatim knows. `onUpgrade` receives the fuller outline of
 *  the place when it arrives, so that the caller can put it on the screen without the first answer having waited for it. */
export async function geocode(raw: string, lang: NameLang, io: NmsIo, onUpgrade?: (p: Place) => void): Promise<Place | null> {
  // a metro line (“Bannan Line”, “西安地铁2号线”) and an airport (“TPE airport”, “LaGuardia Airport”) are looked for before anything else
  const special = await resolveSpecial(raw, lang, io, { search, resolvePlace, hitName });
  if (special) return special;
  const sq = parseStreetQuery(raw);
  if (sq && !sq.number) {
    try {
      const r = await resolveRoad(raw, lang, io, sq);
      if (r) return r;
    } catch (e) { if (e instanceof Error && e.message === 'superseded') throw e; /* Overpass did not answer: show the place instead */ }
    // A road that cannot be found is shown where it was seen, as a point: its words are never answered with the outline of some area.
    const p = await resolvePlace(raw, lang, io);
    if (p && (p.outline || p.admin)) { const { outline: _o, admin: _a, ...rest } = p; void _o; void _a; return rest; }
    return p;
  }
  return resolvePlace(raw, lang, io, onUpgrade);
}
