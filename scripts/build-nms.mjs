// Builds the baked base layer of NMS (Nicque Mapping System) from Natural Earth 1:50m (public domain) and the character tables that let
// Traditional and Simplified Chinese names point at the same place.
//   node scripts/build-nms.mjs /path/to/natural-earth-geojson-dir
// Writes src/nms/data/base.ts and src/nms/data/script.ts. Both files are GENERATED: do not edit them by hand.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as OpenCC from 'opencc-js';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, '..', 'src', 'nms', 'data');
fs.mkdirSync(out, { recursive: true });
const dir = process.argv[2] ?? '/tmp/ne';
const read = (f) => JSON.parse(fs.readFileSync(path.join(dir, f + '.geojson'), 'utf8'));

// ---- lines, simplified and written as zig-zag base-36 deltas of 1/Q degree (Q = 100, about a kilometre)
const Q = 100;
// (formerly 1/20 degree) ------------------------------------------------------
function simplify(pts, tol) {
  if (pts.length < 4) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop();
    let dm = 0, ix = -1;
    const [ax, ay] = pts[a], [bx, by] = pts[b];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = pts[i];
      const t = len ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len)) : 0;
      const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
      if (d > dm) { dm = d; ix = i; }
    }
    if (ix >= 0 && dm > tol) { keep[ix] = 1; st.push([a, ix], [ix, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
const zz = (n) => (n < 0 ? -2 * n - 1 : 2 * n);
const enc = (pts) => {
  let px = 0, py = 0;
  const parts = [];
  for (const [x, y] of pts) {
    const qx = Math.round(x * Q), qy = Math.round(y * Q);
    parts.push(zz(qx - px).toString(36), zz(qy - py).toString(36));
    px = qx; py = qy;
  }
  return parts.join(',');
};
const linesOf = (g) => (g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []);
const ringsOf = (g) => (g.type === 'Polygon' ? g.coordinates : g.type === 'MultiPolygon' ? g.coordinates.flat() : []);

const land = [], lakes = [], rivers = [], borders = [];
for (const f of read('ne_50m_land').features) for (const r of ringsOf(f.geometry)) { const s = simplify(r, 0.006); if (s.length > 3) land.push(enc(s)); }
for (const f of read('ne_50m_lakes').features) {
  if ((f.properties.scalerank ?? 9) > 3) continue;
  for (const r of ringsOf(f.geometry).slice(0, 1)) { const s = simplify(r, 0.01); if (s.length > 3) lakes.push(enc(s)); }
}
const CN_RIVER = { Nile: '尼罗河', Amazon: '亚马孙河', Amazonas: '亚马孙河', Mississippi: '密西西比河', Yangtze: '长江', 'Chang Jiang': '长江', 'Huang He': '黄河', Mekong: '湄公河', Danube: '多瑙河', Rhine: '莱茵河', Volga: '伏尔加河', Ganges: '恒河', Ganga: '恒河', Indus: '印度河', Congo: '刚果河', Niger: '尼日尔河', Zambezi: '赞比西河', Amur: '黑龙江', Yenisey: '叶尼塞河', Ob: '鄂毕河', Lena: '勒拿河', Tigris: '底格里斯河', Euphrates: '幼发拉底河', 'Rio Grande': '格兰德河', Missouri: '密苏里河', Colorado: '科罗拉多河', Yukon: '育空河', Mackenzie: '马更些河', Orinoco: '奥里诺科河', 'Paraná': '巴拉那河', Parana: '巴拉那河', Murray: '墨累河', Irrawaddy: '伊洛瓦底江', Brahmaputra: '雅鲁藏布江', Salween: '怒江', Dnieper: '第聂伯河', Don: '顿河', Ural: '乌拉尔河', 'Saint Lawrence': '圣劳伦斯河', 'St. Lawrence': '圣劳伦斯河', Columbia: '哥伦比亚河', Loire: '卢瓦尔河', Elbe: '易北河', Seine: '塞纳河' };
const riverLabels = [];
for (const f of read('ne_50m_rivers_lake_centerlines').features) {
  const rank = f.properties.scalerank ?? 9;
  if (rank > 5) continue;
  for (const l of linesOf(f.geometry)) {
    const s = simplify(l, 0.012);
    if (s.length < 2) continue;
    rivers.push(enc(s));
    const nm = f.properties.name_en || f.properties.name;
    if (nm && rank <= 4 && s.length > 6) { const m = s[Math.floor(s.length / 2)]; riverLabels.push([nm, CN_RIVER[nm] ?? '', Math.round(m[1] * 20) / 20, Math.round(m[0] * 20) / 20]); }
  }
}
for (const f of read('ne_50m_admin_0_boundary_lines_land').features) for (const l of linesOf(f.geometry)) { const s = simplify(l, 0.012); if (s.length > 1) borders.push(enc(s)); }

// Natural features that get a name or a symbol: mountain ranges, deserts, plateaus (Natural Earth regions), and oceans and seas (marine layer).
const KEEP = { 'Range/mtn': 'r', Desert: 'd', Plateau: 'p' };
const title = (s) => (s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-’'.(])([a-zà-ÿ])/g, (m, a, b) => a + b.toUpperCase()) : s);
const features = [];
const bboxMid = (rings) => {
  let best = rings[0], area = -1;
  for (const r of rings) { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [x, y] of r) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } const a = (x1 - x0) * (y1 - y0); if (a > area) { area = a; best = [(x0 + x1) / 2, (y0 + y1) / 2]; } }
  return best;
};
for (const f of read('regions_polys').features) {
  const p = f.properties;
  const k = KEEP[p.FEATURECLA];
  if (!k) continue;
  const rank = p.SCALERANK ?? 9;
  if (k === 'r' ? rank > 3 : rank > 2) continue;
  const rings = ringsOf(f.geometry);
  if (!rings.length) continue;
  const [lon, lat] = bboxMid(rings);
  const en = title(p.NAME_EN || p.NAME || '');
  if (!en || features.some((x) => x[1] === en && x[0] === k)) continue;
  features.push([k, en, p.NAME_ZH || '', p.NAME_ZHT || p.NAME_ZH || '', Math.round(lat * 20) / 20, Math.round(lon * 20) / 20]);
}
// Oceans and seas have their own points in the marine layer.
const seen = new Set(features.filter((f) => f[0] === 'o' || f[0] === 's').map((f) => f[1]));
for (const f of read('ne_50m_geography_marine_polys').features) {
  const p = f.properties;
  const nm = p.name_en || p.name;
  if (!nm || seen.has(nm) || (p.scalerank ?? 9) > 1) continue;
  const rings = ringsOf(f.geometry);
  if (!rings.length) continue;
  let best = rings[0];
  for (const r of rings) if (r.length > best.length) best = r;
  let sx = 0, sy = 0;
  for (const [x, y] of best) { sx += x; sy += y; }
  features.push([/ocean/i.test(nm) ? 'o' : 's', nm, p.name_zh || '', p.name_zht || p.name_zh || '', Math.round((sy / best.length) * 20) / 20, Math.round((sx / best.length) * 20) / 20]);
}

const body = `// GENERATED by scripts/build-nms.mjs from Natural Earth 1:50m (public domain) — do not edit by hand.
// The base layer of NMS: land, lakes, rivers and country borders as zig-zag base-36 deltas of 1/20 degree ("dx,dy,dx,dy,…"), and the
// named natural features of the Globe: kind (r range, o ocean, s sea, g gulf, d desert, p plateau, k peak), English, Simplified, Traditional, lat, lon.
export const NMS_Q = ${Q};
export const NMS_LAND: string[] = ${JSON.stringify(land)};
export const NMS_LAKES: string[] = ${JSON.stringify(lakes)};
export const NMS_RIVERS: string[] = ${JSON.stringify(rivers)};
export const NMS_BORDERS: string[] = ${JSON.stringify(borders)};
export const NMS_FEATURES: [string, string, string, string, number, number][] = ${JSON.stringify(features)};
export const NMS_RIVER_NAMES: [string, string, number, number][] = ${JSON.stringify(riverLabels)};
`;
fs.writeFileSync(path.join(out, 'base.ts'), body);
console.log('base.ts', (body.length / 1024).toFixed(0), 'KB;', land.length, 'land rings,', lakes.length, 'lakes,', rivers.length, 'rivers,', borders.length, 'borders,', features.length, 'features,', riverLabels.length, 'river labels');

// ---- Traditional ↔ Simplified at the level of one character ----------------------------------------------------------------------
const t2s = OpenCC.Converter({ from: 'tw', to: 'cn' });
const T = [], S = [];
for (let c = 0x4e00; c <= 0x9fff; c++) {
  const ch = String.fromCodePoint(c);
  const s = t2s(ch);
  if (s !== ch && [...s].length === 1) { T.push(ch); S.push(s); }
}
// Characters that Taiwan writes in two ways or that Traditional keeps apart: all fold into one (臺/台, 裏/裡/里, 峯/峰 …).
const EXTRA = [['臺', '台'], ['裏', '里'], ['裡', '里'], ['峯', '峰'], ['羣', '群'], ['綫', '线'], ['線', '线'], ['衞', '卫'], ['衛', '卫'], ['爲', '为'], ['為', '为']];
for (const [t, s] of EXTRA) { const i = T.indexOf(t); if (i >= 0) S[i] = s; else { T.push(t); S.push(s); } }
const sc = `// GENERATED by scripts/build-nms.mjs (OpenCC) — do not edit by hand.
// One character per position: the Traditional (or variant) form and the Simplified character it folds into. NMS compares street and place names
// after folding, so 台北市忠孝東路 and 台北市忠孝东路 are the same place.
export const SCRIPT_T = ${JSON.stringify(T.join(''))};
export const SCRIPT_S = ${JSON.stringify(S.join(''))};
`;
fs.writeFileSync(path.join(out, 'script.ts'), sc);
console.log('script.ts', T.length, 'pairs');
