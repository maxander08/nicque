// NMS — sorts the layers of a decoded vector tile into the form NMS draws from (see tiles.ts). Pure data, no canvas: it runs in the tile worker as well as on the page.
import type { MvtFeature, MvtLayer } from './mvt';
import type { Tags } from './names';
import type { LineKind, PolyKind, PtKind, VTile } from './tiles';

export const WANTED_LAYERS = new Set(['water', 'waterway', 'landcover', 'landuse', 'park', 'building', 'aeroway', 'transportation', 'transportation_name', 'boundary', 'place', 'poi', 'mountain_peak', 'water_name', 'aerodrome_label']);
const isLatin = (s: string) => /[A-Za-z\u00c0-\u024f]/.test(s) && !/[\u0370-\uffff]/.test(s);

/** The names of a feature, reduced to the tags NMS reads (names.ts): the local name, English, Latin, and the Chinese ones. */
function nameTags(p: MvtFeature['props']): Tags {
  const t: Tags = {};
  const s = (k: string) => (typeof p[k] === 'string' ? (p[k] as string) : '');
  const local = s('name');
  if (local) t.name = local;
  const en = s('name:en') || (isLatin(s('name_en')) ? s('name_en') : '');
  if (en) t['name:en'] = en;
  const lat = s('name:latin') || (isLatin(s('name_int')) ? s('name_int') : '');
  if (lat) t['name:latin'] = lat;
  for (const k of ['name:zh-Hans', 'name:zh-Hant', 'name:zh', 'name:zh-TW', 'name:zh-CN', 'name:zh-HK']) { const v = s(k); if (v) t[k] = v; }
  const ref = s('ref'); if (ref) t.ref = ref;
  return t;
}

const ROAD: Record<string, LineKind> = { motorway: 'motorway', trunk: 'motorway', primary: 'primary', secondary: 'secondary', tertiary: 'tertiary', minor: 'street', service: 'service', track: 'service', path: 'path', pier: 'path', rail: 'rail', transit: 'subway', ferry: 'ferry' };
const LANDCOVER: Record<string, PolyKind> = { wood: 'wood', forest: 'wood', grass: 'park', wetland: 'park', farmland: 'farm', sand: 'sand', ice: 'ice' };
const LANDUSE: Record<string, PolyKind> = {
  residential: 'landuse', suburb: 'landuse', neighbourhood: 'landuse', quarter: 'landuse', commercial: 'landuse', industrial: 'landuse', retail: 'landuse', military: 'landuse', railway: 'landuse',
  hospital: 'landuse', school: 'landuse', university: 'landuse', college: 'landuse', kindergarten: 'landuse', bus_station: 'landuse', garages: 'landuse',
  cemetery: 'park', pitch: 'park', playground: 'park', garden: 'park', stadium: 'park', zoo: 'park', theme_park: 'park', dog_park: 'park', allotments: 'farm',
};
const PLACE: Record<string, PtKind> = { continent: 'continent', country: 'country', state: 'state', province: 'state', city: 'city', town: 'town', village: 'village', hamlet: 'village', suburb: 'suburb', quarter: 'suburb', neighbourhood: 'suburb', borough: 'suburb', island: 'island', islet: 'island' };
const POI = new Set(['hospital', 'college', 'school', 'library', 'museum', 'attraction', 'monument', 'stadium', 'zoo', 'park', 'castle', 'art_gallery', 'theatre', 'cinema', 'town_hall', 'police', 'fire_station', 'place_of_worship', 'harbor', 'ferry_terminal', 'aerialway', 'lodging', 'bank', 'post', 'courthouse', 'embassy']);

const push = <T,>(o: Record<string, T[]>, k: string, v: T) => { (o[k] ??= []).push(v); };
const bboxMid = (rings: number[][]): [number, number, number] => {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (const r of rings) for (let i = 0; i < r.length; i += 2) { if (r[i] < x0) x0 = r[i]; if (r[i] > x1) x1 = r[i]; if (r[i + 1] < y0) y0 = r[i + 1]; if (r[i + 1] > y1) y1 = r[i + 1]; }
  return [(x0 + x1) / 2, (y0 + y1) / 2, Math.min(x1 - x0, 1e9)];
};

/** Sorts the layers of a decoded tile into the NMS form. */
export function buildTile(key: string, z: number, x: number, y: number, layers: Record<string, MvtLayer>): VTile {
  const extent = Object.values(layers)[0]?.extent ?? 4096;
  const tile: VTile = { key, z, x, y, extent, polys: {}, lines: {}, borders: { country: [], region: [] }, pts: [], names: [], paths: new Map(), starts: {}, cells: new Map() };
  const poly = (k: PolyKind, rings: number[][]) => { const a = (tile.polys[k] ??= []); (tile.starts[k] ??= []).push(a.length); for (const r of rings) a.push(r); };
  for (const f of layers.landcover?.features ?? []) { const k = LANDCOVER[String(f.props.class)]; if (k && f.type === 3) poly(k, f.geom); }
  for (const f of layers.landuse?.features ?? []) { const k = LANDUSE[String(f.props.class)]; if (k && f.type === 3) poly(k, f.geom); }
  for (const f of layers.park?.features ?? []) {
    if (f.type === 3) {
      poly('park', f.geom);
      if (f.props.name) { const [mx, my, w] = bboxMid(f.geom); tile.pts.push({ k: 'park', x: mx, y: my, rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: String(Math.round(w)) }); }
    } else if (f.type === 1 && f.props.name && f.geom[0]) tile.pts.push({ k: 'park', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: '0' });
  }
  for (const f of layers.water?.features ?? []) if (f.type === 3) poly('water', f.geom);
  for (const f of layers.aeroway?.features ?? []) {
    if (f.type === 3 && f.props.class === 'aerodrome') poly('airport', f.geom);
    else if (f.type === 3 && f.props.class === 'apron') poly('apron', f.geom);
    // a runway and a taxiway are kept apart: they are not drawn like roads (render.ts draws them at the width they have on the ground)
    else if (f.type === 3 && (f.props.class === 'runway' || f.props.class === 'taxiway')) poly('apron', f.geom);
    else if (f.type === 2 && (f.props.class === 'runway' || f.props.class === 'taxiway')) for (const g of f.geom) push(tile.lines, String(f.props.class), g);
  }
  for (const f of layers.building?.features ?? []) if (f.type === 3) poly('building', f.geom);
  for (const f of layers.waterway?.features ?? []) {
    if (f.type !== 2) continue;
    const c = String(f.props.class), k: LineKind = c === 'river' || c === 'canal' ? 'river' : 'stream';
    for (const g of f.geom) push(tile.lines, f.props.brunnel === 'tunnel' ? `${k}:t` : k, g);
  }
  for (const f of layers.transportation?.features ?? []) {
    if (f.type !== 2) continue;
    const k = ROAD[String(f.props.class)];
    if (!k) continue;
    const kk = f.props.brunnel === 'tunnel' ? `${k}:t` : f.props.brunnel === 'bridge' ? `${k}:b` : k;
    for (const g of f.geom) push(tile.lines, kk, g);
  }
  for (const f of layers.boundary?.features ?? []) {
    if (f.type !== 2 || Number(f.props.maritime) === 1) continue;
    const lv = Number(f.props.admin_level);
    const into = lv === 2 ? tile.borders.country : lv <= 4 ? tile.borders.region : null;
    if (into) into.push(...f.geom);
  }
  // names: places, roads, waters, peaks, airports and the points of interest that matter
  for (const f of layers.place?.features ?? []) {
    const k = PLACE[String(f.props.class)];
    if (!k || f.type !== 1 || !f.geom[0] || !f.props.name) continue;
    tile.pts.push({ k, x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props), iso: typeof f.props.iso_a2 === 'string' ? f.props.iso_a2 : undefined });
  }
  for (const f of layers.water_name?.features ?? []) {
    if (!f.props.name) continue;
    const c = String(f.props.class);
    if (f.type === 1 && f.geom[0]) tile.pts.push({ k: c === 'ocean' || c === 'sea' ? 'ocean' : 'water', x: f.geom[0][0], y: f.geom[0][1], rank: 9, t: nameTags(f.props) });
    else if (f.type === 2) for (const g of f.geom) tile.names.push({ k: 'river', p: g, t: nameTags(f.props) });
  }
  for (const f of layers.waterway?.features ?? []) {
    if (f.type === 2 && f.props.name && String(f.props.class) === 'river') for (const g of f.geom) tile.names.push({ k: 'river', p: g, t: nameTags(f.props) });
  }
  for (const f of layers.transportation_name?.features ?? []) {
    if (f.type !== 2 || (!f.props.name && !f.props.ref)) continue;
    const k = ROAD[String(f.props.class)];
    if (!k || k === 'rail' || k === 'subway' || k === 'ferry') continue;
    const t = nameTags(f.props);
    if (!t.name && !t.ref) continue;
    for (const g of f.geom) tile.names.push({ k, p: g, t, ref: t.ref });
  }
  for (const f of layers.poi?.features ?? []) {
    if (f.type !== 1 || !f.geom[0] || !f.props.name) continue;
    const c = String(f.props.class);
    if (c === 'railway' && (f.props.subclass === 'station' || f.props.subclass === 'halt' || f.props.subclass === 'subway')) tile.pts.push({ k: 'station', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
    else if (POI.has(c)) tile.pts.push({ k: 'poi', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
  }
  for (const f of layers.mountain_peak?.features ?? []) if (f.type === 1 && f.geom[0] && f.props.name) tile.pts.push({ k: 'peak', x: f.geom[0][0], y: f.geom[0][1], rank: Number(f.props.rank) || 9, t: nameTags(f.props) });
  for (const f of layers.aerodrome_label?.features ?? []) if (f.type === 1 && f.geom[0] && f.props.name) tile.pts.push({ k: 'airport', x: f.geom[0][0], y: f.geom[0][1], rank: 5, t: nameTags(f.props) });
  return tile;
}

