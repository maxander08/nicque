// NMS — the connection to OpenStreetMap's data (not its picture tiles). The data comes from Overpass servers as JSON and is drawn by NMS itself.
// Requests wait for a free slot (the servers are shared), try the next server when one is busy or does not answer, and are never repeated for
// the same question while it is in flight.

export interface OvNode { lat: number; lon: number }
export interface OvMember { type: 'node' | 'way' | 'relation'; ref: number; role: string; geometry?: OvNode[] }
export interface OvElement {
  type: 'node' | 'way' | 'relation';
  id: number;
  tags?: Record<string, string>;
  lat?: number; lon?: number;
  geometry?: OvNode[];
  members?: OvMember[];
}
export interface OvResult { elements: OvElement[] }

export const OVERPASS_SERVERS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
/** A server that failed is left alone for a while, so the next question goes to one that answers. */
const badUntil = new Map<string, number>();
const BAD_FOR = 120000;

let running = 0;
const queue: (() => void)[] = [];
const MAX_RUNNING = 2;
const slot = (): Promise<() => void> => new Promise((resolve) => {
  const go = () => { running++; resolve(() => { running--; queue.shift()?.(); }); };
  if (running < MAX_RUNNING) go(); else queue.push(go);
});

const inflight = new Map<string, Promise<OvResult>>();

/** Runs an Overpass QL query and answers its JSON. Throws when no server answers. */
export function overpass(ql: string, timeoutMs = 45000, headers: Record<string, string> = {}): Promise<OvResult> {
  const hit = inflight.get(ql);
  if (hit) return hit;
  const job = (async () => {
    const release = await slot();
    try {
      let last: unknown = new Error('no Overpass server answered');
      const order = [...OVERPASS_SERVERS].sort((a, b) => (badUntil.get(a) ?? 0) - (badUntil.get(b) ?? 0));
      for (const url of order) {
        if ((badUntil.get(url) ?? 0) > Date.now() && url !== order[order.length - 1] && order.some((u) => (badUntil.get(u) ?? 0) <= Date.now())) continue;
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), timeoutMs);
        try {
          const r = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...headers }, signal: ctl.signal });
          if (!r.ok) throw new Error(`Overpass answered ${r.status}`);
          const j = (await r.json()) as OvResult;
          if (!j || !Array.isArray(j.elements)) throw new Error('Overpass answered something else than data');
          return j;
        } catch (e) { last = e; badUntil.set(url, Date.now() + BAD_FOR); } finally { clearTimeout(timer); }
      }
      throw last;
    } finally { release(); }
  })();
  inflight.set(ql, job);
  const done = () => inflight.delete(ql);
  job.then(done, done);
  return job;
}

/** Joins the member ways of a multipolygon into closed rings (outer and inner together: they are drawn with the even-odd rule). */
export function assembleRings(members: OvMember[]): [number, number][][] {
  const segs: [number, number][][] = [];
  for (const m of members) {
    if (m.type !== 'way' || !m.geometry || m.geometry.length < 2 || (m.role !== 'outer' && m.role !== 'inner' && m.role !== '')) continue;
    segs.push(m.geometry.map((p) => [p.lon, p.lat] as [number, number]));
  }
  const rings: [number, number][][] = [];
  const same = (a: [number, number], b: [number, number]) => Math.abs(a[0] - b[0]) < 1e-9 && Math.abs(a[1] - b[1]) < 1e-9;
  const pool = segs.slice();
  while (pool.length) {
    let cur = pool.pop()!;
    let guard = 0;
    while (!same(cur[0], cur[cur.length - 1]) && guard++ < 5000) {
      const end = cur[cur.length - 1];
      let found = -1, rev = false;
      for (let i = 0; i < pool.length; i++) {
        if (same(pool[i][0], end)) { found = i; break; }
        if (same(pool[i][pool[i].length - 1], end)) { found = i; rev = true; break; }
      }
      if (found < 0) break;
      const next = pool.splice(found, 1)[0];
      cur = cur.concat((rev ? next.slice().reverse() : next).slice(1));
    }
    if (cur.length > 3) rings.push(cur);
  }
  return rings;
}
