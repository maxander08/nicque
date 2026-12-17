// Metro sweep, step 1 (network): the list of every metro system on Earth and the geometry of its lines, kept as fixtures so that the check (src/nms/metro.sweep.test.ts)
// is repeatable without the network. Resumable: what is already in qa-tools/metro/cities is not asked for again.
//   node scripts/metro-sweep.mjs list              the systems (Wikidata: instance of “rapid transit system”, the list Wikipedia's “List of metro systems” is built on)
//   node scripts/metro-sweep.mjs fetch [minutes]   the route relations (subway | light_rail | monorail, `out geom`, the query transit.ts asks) of each system, cached gzipped
//   node scripts/metro-sweep.mjs status            how many systems have a fixture
import fs from 'node:fs';
import zlib from 'node:zlib';

const DIR = 'qa-tools/metro';
const CITIES = `${DIR}/cities`;
const MIRRORS = ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const UA = 'nicque-metro-sweep/1.0 (qa script)';
const R = 0.3; // degrees around the system's centre (about 33 km): the area a city view covers at the zoom lines are shown at
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function list() {
  const q = `SELECT ?s ?sLabel ?cityLabel ?countryLabel ?coord ?cityCoord WHERE { ?s wdt:P31 wd:Q5503 . OPTIONAL { ?s wdt:P131 ?city . OPTIONAL { ?city wdt:P625 ?cityCoord } } OPTIONAL { ?s wdt:P17 ?country } OPTIONAL { ?s wdt:P625 ?coord } SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } }`;
  const r = await fetch('https://query.wikidata.org/sparql?query=' + encodeURIComponent(q), { headers: { Accept: 'application/sparql-results+json', 'User-Agent': UA } });
  if (!r.ok) throw new Error('Wikidata answered ' + r.status);
  const rows = (await r.json()).results.bindings;
  const pt = (v) => { const m = /Point\(([-\d.e]+) ([-\d.e]+)\)/.exec(v?.value ?? ''); return m ? { lon: +m[1], lat: +m[2] } : null; };
  const by = new Map();
  for (const x of rows) {
    const id = x.s.value.split('/').pop();
    const c = pt(x.coord) ?? pt(x.cityCoord);
    const e = by.get(id) ?? { id, name: x.sLabel.value, city: x.cityLabel?.value ?? '', country: x.countryLabel?.value ?? '', lat: null, lon: null };
    if (!e.lat && c) { e.lat = c.lat; e.lon = c.lon; }
    if (!e.city && x.cityLabel) e.city = x.cityLabel.value;
    by.set(id, e);
  }
  const out = [...by.values()].sort((a, b) => a.country.localeCompare(b.country) || a.name.localeCompare(b.name));
  fs.mkdirSync(CITIES, { recursive: true });
  fs.writeFileSync(`${DIR}/systems.json`, JSON.stringify(out, null, 1));
  console.log(`${out.length} systems, ${out.filter((e) => e.lat !== null).length} with a position`);
}

const round = (n) => Math.round(n * 1e5) / 1e5;
async function ask(ql, i) {
  let last;
  for (let k = 0; k < MIRRORS.length * 2; k++) {
    const url = MIRRORS[(i + k) % MIRRORS.length];
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 110000);
      const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', 'User-Agent': UA }, signal: ctl.signal });
      clearTimeout(t);
      const text = await r.text();
      if (!r.ok) throw new Error(`${r.status}`);
      const j = JSON.parse(text);
      if (!Array.isArray(j.elements)) throw new Error('no elements');
      // a mirror that leaves the geometry out is a failure of that mirror, as in src/nms/transit.ts (transitCheck)
      if (j.elements.length && !j.elements.some((e) => e.members?.some((m) => m.geometry?.length))) throw new Error('no geometry');
      // an empty answer is believed only when a second mirror gives it too
      if (!j.elements.length) { if (last === 'empty') return j; last = 'empty'; continue; }
      return j;
    } catch (e) { last = last === 'empty' ? 'empty' : String(e.message ?? e); await sleep(1500); }
  }
  if (last === 'empty') return { elements: [] };
  throw new Error(String(last));
}

async function fetchAll(minutes) {
  const systems = JSON.parse(fs.readFileSync(`${DIR}/systems.json`, 'utf8')).filter((s) => s.lat !== null);
  fs.mkdirSync(CITIES, { recursive: true });
  const todo = systems.filter((s) => !fs.existsSync(`${CITIES}/${s.id}.json.gz`));
  if (process.env.REVERSE) todo.reverse(); // a second process can work the list from its other end
  const until = Date.now() + minutes * 60000;
  let done = 0, failed = 0, n = 0;
  const worker = async (w) => {
    while (Date.now() < until) {
      const s = todo[n++]; if (!s) return;
      const b = `${(s.lat - R).toFixed(4)},${(s.lon - R).toFixed(4)},${(s.lat + R).toFixed(4)},${(s.lon + R).toFixed(4)}`;
      try {
        const j = await ask(`[out:json][timeout:100];rel["route"~"^(subway|light_rail|monorail)$"](${b});out geom;`, w);
        const els = j.elements.filter((e) => e.type === 'relation').map((e) => ({ type: 'relation',
          id: e.id, tags: Object.fromEntries(Object.entries(e.tags ?? {}).filter(([k]) => ['colour', 'color', 'ref', 'name', 'name:en', 'network', 'route'].includes(k))),
          members: (e.members ?? []).filter((m) => m.type === 'way').map((m) => ({ type: 'way', ref: m.ref, role: m.role ?? '', geometry: (m.geometry ?? []).map((p) => p && [round(p.lon), round(p.lat)]) })),
        }));
        fs.writeFileSync(`${CITIES}/${s.id}.json.gz`, zlib.gzipSync(JSON.stringify({ id: s.id, box: b, fetched: new Date().toISOString().slice(0, 10), elements: els })));
        done++; console.log(`ok   ${s.id} ${s.name} (${els.length} routes)`);
      } catch (e) { failed++; console.log(`FAIL ${s.id} ${s.name}: ${e.message}`); }
    }
  };
  await Promise.all([worker(0), worker(1)]);
  console.log(`fetched ${done}, failed ${failed}, left ${Math.max(0, todo.length - n)}`);
}

const [mode, arg] = process.argv.slice(2);
if (mode === 'list') await list();
else if (mode === 'fetch') await fetchAll(Number(arg ?? 10));
else if (mode === 'status') { const s = JSON.parse(fs.readFileSync(`${DIR}/systems.json`, 'utf8')); console.log(`${fs.readdirSync(CITIES).length} of ${s.filter((x) => x.lat !== null).length} systems have a fixture`); }
else console.log('usage: node scripts/metro-sweep.mjs list | fetch [minutes] | status');
