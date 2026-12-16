// NMS — the baked base layer of the world (Natural Earth, public domain): land, lakes, rivers, country borders, the named natural features, and the
// cities and countries the program already knows. Used by the Globe at every zoom and by the Map where no street data is wanted (below zoom 9).
import { NMS_BORDERS, NMS_FEATURES, NMS_LAKES, NMS_LAND, NMS_Q, NMS_RIVERS, NMS_RIVER_NAMES } from './data/base';
import { NMS_COUNTRIES } from './data/countries';
import { CITY_DATA } from '../core/data/cities';
import { COUNTRY_GEO, PLACE_GEO, PLACE_HANS, PLACE_HANT } from '../core/data/places';
import { asHans, asHant } from './script';

export type Line = Float32Array; // lon, lat, lon, lat …

const unzz = (n: number) => (n & 1 ? -(n + 1) / 2 : n / 2);
export function decodeLine(s: string): Line {
  const parts = s.split(',');
  const out = new Float32Array(parts.length);
  let x = 0, y = 0;
  for (let i = 0; i + 1 < parts.length; i += 2) {
    x += unzz(parseInt(parts[i], 36)); y += unzz(parseInt(parts[i + 1], 36));
    out[i] = x / NMS_Q; out[i + 1] = y / NMS_Q;
  }
  return out;
}

export interface Base { land: Line[]; lakes: Line[]; rivers: Line[]; borders: Line[] }
let base: Base | null = null;
export function worldBase(): Base {
  return (base ??= { land: NMS_LAND.map(decodeLine), lakes: NMS_LAKES.map(decodeLine), rivers: NMS_RIVERS.map(decodeLine), borders: NMS_BORDERS.map(decodeLine) });
}

export interface Feature { kind: string; en: string; hans: string; hant: string; lat: number; lon: number }
let feats: Feature[] | null = null;
/** Mountain ranges, deserts, plateaus, oceans and seas (kind r, d, p, o, s, g), then the large rivers (kind v), each named in the three languages. */
export function worldFeatures(): Feature[] {
  if (feats) return feats;
  feats = NMS_FEATURES.map(([k, en, zh, zht, lat, lon]) => ({ kind: k, en, hans: asHans(zh || en), hant: asHant(zht || zh || en), lat, lon }));
  for (const [en, zh, lat, lon] of NMS_RIVER_NAMES) feats.push({ kind: 'v', en, hans: zh || en, hant: zh ? asHant(zh) : en, lat, lon });
  return feats;
}

/** A city or a country. `local` is the name in the place's own script (when it is not the English one), `rank` orders countries (1 is the biggest label). */
export interface World { name: string; hans: string; hant: string; lat: number; lon: number; pop: number; local?: string; hansLocal?: string; rank?: number; iso?: string }
let cities: World[] | null = null;
let countries: World[] | null = null;
export function worldCities(): World[] {
  if (cities) return cities;
  cities = [];
  for (const [cc, , rows] of CITY_DATA.c) {
    const geo = (PLACE_GEO[cc] ?? '').split(';'), s = (PLACE_HANS[cc] ?? '').split('|'), t = (PLACE_HANT[cc] ?? '').split('|');
    rows.forEach(([name, , pop], i) => {
      const g = geo[i]?.split(',');
      if (!g || g.length < 2) return;
      cities!.push({ name, hans: s[i] || name, hant: t[i] || s[i] || name, lat: Number(g[0]), lon: Number(g[1]), pop });
    });
  }
  return cities.sort((a, b) => b.pop - a.pop);
}
/** Countries where Chinese is an official script: it is the name in their own script when the tiles hold none. */
const CHINESE_LOCAL = new Set(['HK', 'MO']);
/** Every country, labelled at the middle of the country (never at its capital), with its English name and the name in its own script. */
export function worldCountries(): World[] {
  if (countries) return countries;
  countries = NMS_COUNTRIES.map(([iso, en, local, zh, zht, lat, lon, rank]) => {
    const g = COUNTRY_GEO[iso];
    const hans = g?.[0] || zh || en, hant = g?.[1] || zht || g?.[0] || zh || en;
    return { name: en, hans, hant, lat, lon, pop: 0, local: local || (CHINESE_LOCAL.has(iso) ? hant : ''), rank, iso };
  });
  return countries;
}
