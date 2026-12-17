// NMS — two kinds of place that are not roads or areas: a metro line and an airport.
//
//   Metro lines. “Bannan Line”, “Taipei Metro Bannan Line”, “板南線”, “Xi'an Metro Line 2”, “西安地铁2号线”, “Piccadilly line”, “Ligne 14”: the whole line is found (every stretch of it,
//   both directions) and the Map draws it in the colour the operator gives the line. A line is found by its English name and by the name it has where it is, like a road is.
//   Airports. “TPE airport”, “WSSS airport”, “New York JFK Airport”, “LaGuardia Airport”: a code (IATA or ICAO) next to the word airport finds the airport, and a name is looked up like any place.
import type { Hit, NmsIo } from './geocoder';
import { geometryCheck } from './overpass';
import type { Place, Ring } from '../core/geo';
import { allNames, cnNumber, normTags, pickName, type NameLang, type Tags } from './names';
import { cjkPattern, fold, hasCJK } from './script';
import { lineColor, lineTitle, METRO_KINDS, readRoutes, type MetroRoute } from './transit';

export interface Helpers {
  search(io: NmsIo, q: string, lang: NameLang, o?: { polygon?: boolean; limit?: number }): Promise<Hit[]>;
  resolvePlace(raw: string, lang: NameLang, io: NmsIo): Promise<Place | null>;
  hitName(h: Hit, lang: NameLang): string;
}

// ---- metro lines -------------------------------------------------------------------------------------------------------------------

export interface LineQuery { num: number | null; words: string[]; cjk: string }

const LINE_WORD = /(?:^|[^a-z])(?:line|lines|ligne|linea|línea|linie|linha|lijn)(?![a-z])/i;
const TRANSIT_WORD = /(?:^|[^a-z])(?:metro|métro|subway|mrt|mtr|lrt|underground|tube|u-?bahn|s-?bahn|rapid transit|light rail|monorail|tram)(?![a-z])/i;
const CJK_LINE = /(?:地[铁鐵]|捷[運运]|[轻輕]軌|[轻輕]轨|軌道交通|轨道交通|地下鉄|지하철|[線线綫](?![a-z])|[號号][線线綫])/;
const GENERIC = new Set(['metro', 'métro', 'subway', 'mrt', 'mtr', 'lrt', 'underground', 'tube', 'line', 'lines', 'ligne', 'linea', 'línea', 'linie', 'linha', 'lijn', 'rapid', 'transit', 'light', 'rail', 'monorail', 'ubahn', 'sbahn', 'u', 's', 'bahn', 'the', 'of', 'route', 'l', 'no']);
const CJK_GENERIC = /地[铁鐵]|捷[運运]|[轻輕]軌|[轻輕]轨|軌道交通|轨道交通|地下鉄|지하철|[線线綫]|[號号]|路線|线路|市/g;

/** Splits what was typed into the number of the line, the words of its name (or of the city it is in) and the Chinese part. Null when the text is not about a metro line. */
export function parseLineQuery(raw: string): LineQuery | null {
  const text = raw.normalize('NFKC').replace(/[’‘`]/g, "'").replace(/\s+/g, ' ').trim();
  if (!text || text.length > 80) return null;
  const hasCjkLine = CJK_LINE.test(text);
  const latin = LINE_WORD.test(text) || (TRANSIT_WORD.test(text) && /\d/.test(text));
  if (!hasCjkLine && !latin) return null;
  // “Main Street Line” is a road, not a line; a text that has a road word and no word of transit is left to the roads
  if (!hasCjkLine && !TRANSIT_WORD.test(text) && /\b(?:road|street|avenue|boulevard|lane|drive|rd|st|ave)\b/i.test(text)) return null;
  let num: number | null = null;
  let rest = text;
  const cj = /(\d{1,2}|[一二三四五六七八九十]{1,3})\s*[號号]?\s*[線线綫]/.exec(rest);
  if (cj) { num = cnNumber(cj[1]); rest = rest.replace(cj[0], ' '); }
  else {
    const a = /(?:^|\s)(?:line|ligne|linea|línea|linie|linha|lijn|l)\.?\s*(\d{1,2})(?!\d)/i.exec(rest) ?? /(?:^|\s)(\d{1,2})\s*(?:号|號)?\s*line(?![a-z])/i.exec(rest) ?? /(?:^|\s)u\s?-?\s?(\d{1,2})(?!\d)/i.exec(rest);
    if (a) { num = Number(a[1]); rest = rest.replace(a[0], ' '); }
  }
  const cjk = (rest.match(/[\u3400-\u9fff\uf900-\ufaff]+/g) ?? []).join('').replace(CJK_GENERIC, '');
  const words = fold(rest.replace(/[\u3400-\u9fff\uf900-\ufaff]+/g, ' ')).split(' ').filter((w) => w && !GENERIC.has(w) && !/^\d+$/.test(w));
  if (num === null && !words.length && !cjk) return null;
  return { num, words, cjk };
}

const acc = (c: string) => ({ a: '[aàáâãäåāăą]', e: '[eèéêëēĕėęě]', i: '[iìíîïĩīĭįı]', o: '[oòóôõöøōŏő]', u: '[uùúûüũūŭůűų]', c: '[cçćĉċč]', n: '[nñńņň]', s: '[sśŝşš]', z: '[zźżž]' } as Record<string, string>)[c] ?? c;
const wordPattern = (w: string) => [...w.replace(/[^a-z0-9]/g, '')].map(acc).join('');

const bboxStr = (b: [number, number, number, number]) => b.map((v) => v.toFixed(5)).join(',');

/** The Overpass query for the routes of a line: by its number inside a city, or by its name. */
export function lineQuery(q: LineQuery, bbox: [number, number, number, number] | null, extraNames: string[] = []): string {
  const box = bbox ? `(${bboxStr(bbox)})` : '';
  const base = `rel["route"~"^(${METRO_KINDS})$"]`;
  const parts: string[] = [];
  if (q.num !== null && bbox) {
    parts.push(`${base}["ref"~"^[A-Za-z]?${q.num}$"]${box};`);
    parts.push(`${base}["name"~"(^|[^0-9])${q.num}[ ]?(号|號|线|線|綫|[ ]?line)|(line|ligne|linea|línea|linie)[ ]?${q.num}([^0-9]|$)",i]${box};`);
  } else {
    const pats = new Set<string>();
    const w = [...q.words].sort((a, b) => b.length - a.length)[0];
    if (w) pats.add(wordPattern(w));
    if (q.cjk) pats.add(cjkPattern(q.cjk));
    for (const n of extraNames) { const c = n.replace(/[()[\]{}.*+?^$|\\]/g, ''); if (c.length >= 2) pats.add(hasCJK(c) ? cjkPattern(c) : c); }
    const pat = [...pats].join('|');
    if (!pat) return '';
    for (const k of ['name', 'name:en', 'name:zh', 'name:zh-Hant', 'name:zh-Hans', 'alt_name', 'official_name']) parts.push(`${base}["${k}"~"${pat.replace(/"/g, '\\"')}",i]${box};`);
  }
  return `[out:json][timeout:60];(${parts.join('')});out geom;`;
}

/** Does a route belong to the line that was asked for? */
export function routeMatches(tags: Tags, q: LineQuery, inRegion: boolean): boolean {
  const names = allNames(normTags(tags));
  const texts = [...names, tags.network ?? '', tags.operator ?? ''].map((t) => fold(t));
  if (q.num !== null) {
    const ref = /\d+/.exec(tags.ref ?? '');
    const fromName = names.map((n) => /(?:line|ligne|linea|línea|linie)\s*(\d+)|(\d+)\s*[號号]?\s*[線线綫]/i.exec(n)).find(Boolean);
    const n = ref ? Number(ref[0]) : fromName ? Number(fromName[1] ?? fromName[2]) : NaN;
    if (n !== q.num) return false;
    if (inRegion) return true;
  }
  for (const w of q.words) if (!texts.some((t) => t.includes(w))) return false;
  if (q.cjk && !texts.some((t) => t.includes(fold(q.cjk)))) return false;
  return true;
}

const dist2 = (a: [number, number], b: [number, number]) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2;

/** The place of a metro line: every way of it as a line, in the colour of the line. */
export function placeOfLine(raw: string, lang: NameLang, routes: MetroRoute[]): Place | null {
  if (!routes.length) return null;
  // the same name, number and colour is one line (both directions, and the short-turn variants of it)
  const groups = new Map<string, MetroRoute[]>();
  for (const r of routes) {
    const k = `${r.tags.network ?? ''}|${r.tags.ref ?? ''}|${lineColor(r.tags)}|${lineTitle(r.tags['name:en'] || r.tags.name || '')}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const count = (g: MetroRoute[]) => new Set(g.flatMap((r) => r.ways.map((w) => w.ref))).size;
  const best = [...groups.values()].sort((a, b) => count(b) - count(a))[0];
  const seen = new Set<number>();
  const lines: Ring[] = [];
  for (const r of best) for (const w of r.ways) { if (seen.has(w.ref)) continue; seen.add(w.ref); lines.push(w.pts); }
  let s = 90, w0 = 180, n = -90, e = -180;
  for (const l of lines) for (const [x, y] of l) { if (y < s) s = y; if (y > n) n = y; if (x < w0) w0 = x; if (x > e) e = x; }
  const mid: [number, number] = [(w0 + e) / 2, (s + n) / 2];
  let at = lines[0][0], bestD = Infinity;
  for (const l of lines) for (const p of l) { const d = dist2(p, mid); if (d < bestD) { bestD = d; at = p; } }
  const tags = normTags(best[0].tags);
  const name = lineTitle(pickName(tags, lang)) || raw;
  return { query: raw, name, label: name, lat: at[1], lon: at[0], bbox: [s, w0, n, e], kind: 'metro line', lines, color: lineColor(tags), source: 'osm' };
}

export async function resolveMetroLine(raw: string, lang: NameLang, io: NmsIo, h: Helpers): Promise<Place | null> {
  const q = parseLineQuery(raw);
  if (!q) return null;
  let bbox: [number, number, number, number] | null = null;
  if (q.num !== null) {
    // a number belongs to a city: “Xi'an Metro Line 2”
    const ctx = [q.words.join(' '), q.cjk].filter(Boolean).join(' ');
    if (!ctx) return null;
    const hit = (await h.search(io, ctx, lang, { limit: 1 }))[0];
    if (!hit) return null;
    const b = hit.boundingbox?.map(Number);
    const la = Number(hit.lat), lo = Number(hit.lon);
    bbox = b && b.length === 4 ? [b[0] - 0.03, b[2] - 0.03, b[1] + 0.03, b[3] + 0.03] : [la - 0.3, lo - 0.3, la + 0.3, lo + 0.3];
  }
  let routes: MetroRoute[] = [];
  const ask = async (extra: string[]) => {
    const ql = lineQuery(q, bbox, extra);
    if (!ql) return [];
    return readRoutes((await io.overpass(ql, { check: geometryCheck })).elements).filter((r) => routeMatches(r.tags, q, !!bbox));
  };
  routes = await ask([]);
  if (!routes.length && q.num === null) {
    // the line may be known by a name that is not the one that was typed: what a search for it finds is called that too
    const hits = await h.search(io, raw, lang, { limit: 3 });
    const names = hits.flatMap((x) => (x.namedetails ? allNames(normTags(Object.fromEntries(Object.entries(x.namedetails).map(([k, v]) => [/^(?:name|alt_name|official_name|int_name|short_name)(?::|$)/.test(k) ? k : `name:${k}`, v])))) : []));
    const cjkNames = [...new Set(names.filter(hasCJK).map((n) => n.replace(/[線线綫].*$/, '')).filter((n) => n.length >= 2))];
    if (cjkNames.length) routes = (await ask(cjkNames)).filter((r) => allNames(normTags(r.tags)).some((n) => cjkNames.some((c) => fold(n).includes(fold(c)))));
  }
  return placeOfLine(raw, lang, routes);
}

// ---- airports ----------------------------------------------------------------------------------------------------------------------

/** The well-known airports by their IATA and ICAO codes: found at once, by the name Nominatim knows them by. Any other code is looked up in OpenStreetMap. */
const AIRPORTS: Record<string, string> = {
  TPE: 'Taiwan Taoyuan International Airport', RCTP: 'Taiwan Taoyuan International Airport', TSA: 'Taipei Songshan Airport', RCSS: 'Taipei Songshan Airport', KHH: 'Kaohsiung International Airport', RCKH: 'Kaohsiung International Airport',
  SIN: 'Singapore Changi Airport', WSSS: 'Singapore Changi Airport', HKG: 'Hong Kong International Airport', VHHH: 'Hong Kong International Airport', MFM: 'Macau International Airport',
  JFK: 'John F. Kennedy International Airport', KJFK: 'John F. Kennedy International Airport', LGA: 'LaGuardia Airport', KLGA: 'LaGuardia Airport', EWR: 'Newark Liberty International Airport', KEWR: 'Newark Liberty International Airport',
  LAX: 'Los Angeles International Airport', KLAX: 'Los Angeles International Airport', SFO: 'San Francisco International Airport', KSFO: 'San Francisco International Airport', ORD: "O'Hare International Airport", KORD: "O'Hare International Airport",
  ATL: 'Hartsfield–Jackson Atlanta International Airport', KATL: 'Hartsfield–Jackson Atlanta International Airport', DFW: 'Dallas Fort Worth International Airport', SEA: 'Seattle–Tacoma International Airport', BOS: 'Logan International Airport', MIA: 'Miami International Airport',
  YYZ: 'Toronto Pearson International Airport', YVR: 'Vancouver International Airport',
  LHR: 'Heathrow Airport', EGLL: 'Heathrow Airport', LGW: 'Gatwick Airport', EGKK: 'Gatwick Airport', STN: 'London Stansted Airport', LCY: 'London City Airport',
  CDG: 'Paris Charles de Gaulle Airport', LFPG: 'Paris Charles de Gaulle Airport', ORY: 'Paris Orly Airport', LFPO: 'Paris Orly Airport',
  AMS: 'Amsterdam Airport Schiphol', EHAM: 'Amsterdam Airport Schiphol', FRA: 'Frankfurt Airport', EDDF: 'Frankfurt Airport', MUC: 'Munich Airport', EDDM: 'Munich Airport', BER: 'Berlin Brandenburg Airport', EDDB: 'Berlin Brandenburg Airport',
  MAD: 'Adolfo Suárez Madrid–Barajas Airport', BCN: 'Josep Tarradellas Barcelona–El Prat Airport', FCO: 'Leonardo da Vinci–Fiumicino Airport', ZRH: 'Zurich Airport', VIE: 'Vienna International Airport', IST: 'Istanbul Airport', DXB: 'Dubai International Airport', OMDB: 'Dubai International Airport', DOH: 'Hamad International Airport',
  NRT: 'Narita International Airport', RJAA: 'Narita International Airport', HND: 'Tokyo Haneda Airport', RJTT: 'Tokyo Haneda Airport', KIX: 'Kansai International Airport', ICN: 'Incheon International Airport', RKSI: 'Incheon International Airport', GMP: 'Gimpo International Airport',
  PEK: 'Beijing Capital International Airport', PKX: 'Beijing Daxing International Airport', PVG: 'Shanghai Pudong International Airport', SHA: 'Shanghai Hongqiao International Airport', CAN: 'Guangzhou Baiyun International Airport', SZX: "Shenzhen Bao'an International Airport", XIY: "Xi'an Xianyang International Airport", CTU: 'Chengdu Shuangliu International Airport',
  BKK: 'Suvarnabhumi Airport', DMK: 'Don Mueang International Airport', KUL: 'Kuala Lumpur International Airport', CGK: 'Soekarno–Hatta International Airport', WIII: 'Soekarno–Hatta International Airport', SUB: 'Juanda International Airport', WARR: 'Juanda International Airport', DPS: 'Ngurah Rai International Airport', MNL: 'Ninoy Aquino International Airport', SGN: 'Tan Son Nhat International Airport', HAN: 'Noi Bai International Airport',
  DEL: 'Indira Gandhi International Airport', BOM: 'Chhatrapati Shivaji Maharaj International Airport', SYD: 'Sydney Airport', YSSY: 'Sydney Airport', MEL: 'Melbourne Airport', AKL: 'Auckland Airport', JNB: 'O. R. Tambo International Airport', GRU: 'São Paulo–Guarulhos International Airport', MEX: 'Mexico City International Airport',
};
const STOP = new Set(['THE', 'NEW', 'AND', 'FOR', 'CITY', 'OLD', 'INTL', 'ITS', 'AIR', 'PORT']);
const AIRPORT_WORD = /(?:^|[^a-z])(?:airport|airfield|aerodrome|airbase|flughafen|aéroport|aeroport|aeropuerto|aeroporto|luchthaven)(?![a-z])|机场|機場|空港|공항/i;

/** The codes (IATA: three letters, ICAO: four) in a text that is about an airport, in the order they were written. */
export function airportCodes(raw: string): string[] {
  if (!AIRPORT_WORD.test(raw)) return [];
  const out: string[] = [];
  for (const tok of raw.normalize('NFKC').split(/[\s,，;:/()-]+/)) {
    if (!/^[A-Za-z]{3,4}$/.test(tok)) continue;
    const up = tok.toUpperCase();
    if (STOP.has(up)) continue;
    // a code is written in capitals, or is a code the program knows
    if (tok === up || up in AIRPORTS) out.push(up);
  }
  return out;
}

export async function resolveAirport(raw: string, lang: NameLang, io: NmsIo, h: Helpers): Promise<Place | null> {
  const codes = airportCodes(raw);
  if (!codes.length) return null;
  for (const c of codes) {
    if (!(c in AIRPORTS)) continue;
    const p = await h.resolvePlace(AIRPORTS[c], lang, io);
    if (p) return { ...p, query: raw };
  }
  // any other code: the aerodrome that has it as its IATA or ICAO code
  for (const c of codes) {
    const ql = `[out:json][timeout:25];(nwr["aeroway"="aerodrome"]["iata"="${c}"];nwr["aeroway"="aerodrome"]["icao"="${c}"];);out tags bb center;`;
    const els = (await io.overpass(ql)).elements as unknown as { tags?: Tags; lat?: number; lon?: number; center?: { lat: number; lon: number }; bounds?: { minlat: number; minlon: number; maxlat: number; maxlon: number } }[];
    const e = els.find((x) => x.tags);
    if (!e) continue;
    const lat = e.lat ?? e.center?.lat, lon = e.lon ?? e.center?.lon;
    if (lat === undefined || lon === undefined) continue;
    const b = e.bounds;
    const name = pickName(normTags(e.tags as Tags), lang) || c;
    return { query: raw, name, label: name, lat, lon, bbox: b ? [b.minlat, b.minlon, b.maxlat, b.maxlon] : [lat - 0.02, lon - 0.02, lat + 0.02, lon + 0.02], kind: 'airport', source: 'osm' };
  }
  return null;
}

/** A metro line or an airport, when the text asks for one. Never throws except when the lookup was replaced by a newer one. */
export async function resolveSpecial(raw: string, lang: NameLang, io: NmsIo, h: Helpers): Promise<Place | null> {
  for (const f of [resolveMetroLine, resolveAirport]) {
    try {
      const p = await f(raw, lang, io, h);
      if (p) return p;
    } catch (e) { if (e instanceof Error && e.message === 'superseded') throw e; /* the services did not answer: the other ways of looking it up follow */ }
  }
  return null;
}
