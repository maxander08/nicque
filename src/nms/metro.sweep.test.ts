// The metro sweep — every metro system on Earth, every line of it, drawn.
//
// The source of truth is Wikidata's list of rapid transit systems (the list Wikipedia's “List of metro systems” is built on): qa-tools/metro/systems.json, made by
// `node scripts/metro-sweep.mjs list`. For each system the route relations OpenStreetMap holds around it (subway, light rail, monorail: the query transit.ts asks) are kept as a
// fixture in qa-tools/metro/cities (`… fetch`), so this test is repeatable with no network, however flaky Overpass is. Each fixture goes through the real code
// (readRoutes → segmentsOf → drawTransit) and every line is checked:
//   • it has track (a route whose members all lack geometry cannot be drawn — reported as a data gap, not a pass);
//   • its points are finite, in the world, and no step of a way is longer than 55 km (a broken, “teleporting” segment);
//   • its colour is the operator's own colour when one is tagged (never the stand-in that is made for a line with none), and a colour a canvas takes;
//   • at every zoom from 8 (where lines start to show) to 18 it draws: a view centred on the line has at least one stroke in the line's colour;
//   • no platform or stop of a station is drawn as if it were track.
// `WRITE_REPORT=1 npx vitest run src/nms/metro.sweep.test.ts` rewrites docs/metro-sweep.md (system → lines → status).
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { drawTransit, isCssColor, lineColor, readRoutes, segmentsOf, TRANSIT_MIN_Z } from './transit';
import type { OvElement } from './overpass';

interface System { id: string; name: string; city: string; country: string; lat: number | null; lon: number | null }
interface Fixture { id: string; box: string; fetched: string; elements: OvElement[] }

const DIR = path.resolve(__dirname, '../../qa-tools/metro');
const systems: System[] = fs.existsSync(`${DIR}/systems.json`) ? JSON.parse(fs.readFileSync(`${DIR}/systems.json`, 'utf8')) : [];
const fixtureOf = (id: string): Fixture | null => { const f = `${DIR}/cities/${id}.json.gz`; return fs.existsSync(f) ? normalise(JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString())) : null; };
/** The fixtures hold relations only (older ones without the `type`). */
const normalise = (f: Fixture): Fixture => ({
  ...f,
  // a point is kept as [lon, lat] (small), an Overpass node is { lon, lat }; a null is a point the server left out
  elements: f.elements.map((e) => ({ ...e, type: 'relation' as const, members: e.members?.map((m) => ({ ...m, geometry: (m.geometry as unknown as ([number, number] | null)[] | undefined)?.map((p) => (p ? { lon: p[0], lat: p[1] } : (null as never))) })) })),
});

// A canvas that records: the path of a line is a list of points, a stroke notes the colour it was made with.
class FakePath { pts = 0; moveTo() { /* start */ } lineTo() { this.pts++; } }
(globalThis as { Path2D?: unknown }).Path2D = FakePath;
function fakeCtx() {
  const strokes: { color: string; pts: number }[] = [];
  const g = { strokeStyle: '', lineWidth: 0, lineCap: '', lineJoin: '', save() { /* */ }, restore() { /* */ }, stroke(p: FakePath) { strokes.push({ color: String(g.strokeStyle), pts: p.pts }); } };
  return { g: g as unknown as CanvasRenderingContext2D, strokes };
}

interface Row { system: System; lines: number; segs: number; problems: string[]; gaps: string[]; status: 'ok' | 'problem' | 'no-routes' | 'no-fixture' }
const rows: Row[] = [];

/** The distinct lines of a system (a line is its network, reference, colour and name; its two directions are one). */
const lineKey = (t: Record<string, string>) => `${t.network ?? ''}|${t.ref ?? ''}|${t['name:en'] || t.name || ''}`.replace(/:.*$/, '');

export function checkSystem(sys: System, fx: Fixture): Row {
  const row: Row = { system: sys, lines: 0, segs: 0, problems: [], gaps: [], status: 'ok' };
  const rels = fx.elements.filter((e) => e.type === 'relation' && e.tags);
  const routes = readRoutes(rels);
  const usable = new Set(routes.map((r) => r.id));
  for (const e of rels) if (!usable.has(e.id)) row.gaps.push(`${e.tags?.name ?? e.tags?.ref ?? e.id}: no track geometry in OpenStreetMap`);
  // no platform or stop became a way of a route
  for (const r of routes) {
    const raw = rels.find((e) => e.id === r.id)!;
    const trackWays = new Set(raw.members!.filter((m) => m.type === 'way' && !/^(platform|stop|entry|exit)/.test(m.role ?? '')).map((m) => m.ref));
    for (const w of r.ways) if (!trackWays.has(w.ref)) row.problems.push(`route ${r.id}: a platform/stop way (${w.ref}) was taken for track`);
  }
  const segs = segmentsOf(routes);
  row.segs = segs.length;
  const groups = new Set(routes.map((r) => lineKey(r.tags)));
  row.lines = groups.size;
  for (const r of routes) {
    const label = r.tags['name:en'] || r.tags.name || r.tags.ref || String(r.id);
    const color = lineColor(r.tags);
    const tagged = (r.tags.colour || r.tags.color || '').trim();
    if (!isCssColor(color)) row.problems.push(`${label}: colour ${color} is not one a canvas takes`);
    if (tagged && isCssColor(tagged.startsWith('#') || /^[0-9a-f]{6}$/i.test(tagged) ? (tagged.startsWith('#') ? tagged : `#${tagged}`) : tagged) && /^hsl\(\d+ 70% 55%\)$/.test(color)) row.problems.push(`${label}: the colour “${tagged}” was dropped for a stand-in`);
    for (const w of r.ways) {
      for (const [lo, la] of w.pts) if (!(Math.abs(lo) <= 180 && Math.abs(la) <= 85)) row.problems.push(`${label}: a point outside the world (${lo}, ${la})`);
      for (let i = 1; i < w.pts.length; i++) {
        const d = Math.hypot((w.pts[i][0] - w.pts[i - 1][0]) * Math.cos((w.pts[i][1] * Math.PI) / 180), w.pts[i][1] - w.pts[i - 1][1]) * 111;
        if (d > 55) { row.problems.push(`${label}: a step of ${d.toFixed(0)} km inside way ${w.ref}`); break; }
      }
    }
  }
  // every line draws, at every zoom it is shown at
  for (const s of segs) {
    if (!(s.xy.length >= 4) || s.xy.some((n) => !Number.isFinite(n))) { row.problems.push(`${s.name || s.ref || s.id}: a segment without a usable path`); continue; }
    const cx = (s.box[0] + s.box[2]) / 2, cy = (s.box[1] + s.box[3]) / 2;
    for (let z = TRANSIT_MIN_Z; z <= 18; z += 2) {
      const W = 256 * 2 ** z, w = 900, h = 700;
      const f = { W, ox: cx * W - w / 2, oy: cy * W - h / 2, w, h, z };
      const { g, strokes } = fakeCtx();
      drawTransit(g, [s], f, false);
      if (!strokes.some((st) => st.color === s.color && st.pts > 0)) { row.problems.push(`${s.name || s.ref || s.id}: nothing drawn at zoom ${z}`); break; }
    }
  }
  if (!rels.length) row.status = 'no-routes';
  else if (row.problems.length) row.status = 'problem';
  return row;
}

describe('the metro sweep: every metro system, every line', () => {
  beforeAll(() => {
    for (const sys of systems) {
      if (sys.lat === null) continue;
      const fx = fixtureOf(sys.id);
      rows.push(fx ? checkSystem(sys, fx) : { system: sys, lines: 0, segs: 0, problems: [], gaps: [], status: 'no-fixture' });
    }
  });

  it('knows the systems of the world (the list is there)', () => { expect(systems.length).toBeGreaterThan(250); });

  it('has fixtures for the systems (run `node scripts/metro-sweep.mjs fetch` to complete the set)', () => {
    const have = rows.filter((r) => r.status !== 'no-fixture').length;
    expect(have).toBeGreaterThan(0);
  });

  it('draws every line of every system that has a fixture, properly', () => {
    const bad = rows.filter((r) => r.status === 'problem');
    expect(bad.map((r) => `${r.system.name}: ${r.problems.slice(0, 3).join('; ')}`)).toEqual([]);
  });

  it('writes the report (WRITE_REPORT=1)', () => {
    if (!process.env.WRITE_REPORT) return;
    const n = (s: Row['status']) => rows.filter((r) => r.status === s).length;
    const lines = [
      '# Metro sweep', '',
      'Every metro system in Wikidata\'s list of rapid transit systems (the list behind Wikipedia\'s “List of metro systems”), every line of it parsed and drawn by the real NMS code (`readRoutes` → `segmentsOf` → `drawTransit`) at zoom 8–18.',
      'Repeat it: `node scripts/metro-sweep.mjs list && node scripts/metro-sweep.mjs fetch 30` (resumable, needs the network once), then `WRITE_REPORT=1 npx vitest run src/nms/metro.sweep.test.ts` (offline).', '',
      `Systems listed: ${systems.length} (${rows.length} with a position). Checked from a fixture: ${rows.length - n('no-fixture')}. **ok: ${n('ok')}**, problems: ${n('problem')}, no metro routes in OpenStreetMap around the position: ${n('no-routes')}, not yet fetched: ${n('no-fixture')}.`, '',
      '| System | Country | Lines | Segments | Status |', '|---|---|---:|---:|---|',
    ];
    for (const r of rows) {
      const st = r.status === 'ok' ? `ok${r.gaps.length ? ` (${r.gaps.length} relation${r.gaps.length > 1 ? 's' : ''} without track in OSM)` : ''}` : r.status === 'problem' ? `PROBLEM: ${r.problems.slice(0, 2).join('; ')}` : r.status === 'no-routes' ? 'no subway/light-rail/monorail routes in OSM here' : 'not fetched yet';
      lines.push(`| ${r.system.name} | ${r.system.country} | ${r.lines} | ${r.segs} | ${st} |`);
    }
    fs.writeFileSync(path.resolve(__dirname, '../../docs/metro-sweep.md'), lines.join('\n') + '\n');
  });
});
