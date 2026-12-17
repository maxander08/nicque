// NMS — the connection to OpenStreetMap's data (not its picture tiles). The data comes from Overpass servers as JSON and is drawn by NMS itself.
// Requests wait for a free slot (the servers are shared), try the next server when one is busy or does not answer, and are never repeated for
// the same question while it is in flight.

import { OfflineError, onlineServices } from './online';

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
const BAD_FOR = 45000;

let running = 0;
const queue: (() => void)[] = [];
const MAX_RUNNING = 3;
const slot = (): Promise<() => void> => new Promise((resolve) => {
  const go = () => { running++; resolve(() => { running--; queue.shift()?.(); }); };
  if (running < MAX_RUNNING) go(); else queue.push(go);
});

const inflight = new Map<string, Promise<OvResult>>();

/** Runs an Overpass QL query and answers its JSON. Throws when no server answers. */
const HEDGE = 12000;

/** What an answer is worth. `ok`: it holds what was asked for. `empty`: valid, and nothing is there. `bad`: valid JSON that is not an answer to the question (a mirror that
 *  left the geometry out, for one): the mirror is treated as having failed and the next one is asked. */
export type Verdict = 'ok' | 'empty' | 'bad';
export interface OvOptions {
  /** Judges each answer. Without it every answer that is JSON with `elements` is taken. */
  check?: (r: OvResult) => Verdict;
  /** How many servers must say “empty” before it is believed (default 1). An empty answer is also what a degraded mirror gives, so a question whose answer is rarely empty asks twice. */
  confirmEmpty?: number;
}

/**
 * The verdict for an answer that is meant to carry geometry (`out geom;`): no elements is empty; an element that has the geometry of a way, or a member with geometry, is
 * good; elements without any geometry are what a mirror answers when it is not running the version the query was written for (`out tags geom` gives tags only there).
 */
export function geometryCheck(r: OvResult): Verdict {
  if (!r.elements.length) return 'empty';
  for (const e of r.elements) {
    if (e.geometry?.length) return 'ok';
    if (e.members?.some((m) => m.geometry?.length)) return 'ok';
  }
  return 'bad';
}

/** Asks the servers one after the other, but does not wait for a slow one: when a server has not answered in a few seconds the next one is asked too, and the first answer wins. */
function hedged(order: string[], ql: string, timeoutMs: number, headers: Record<string, string>, opts: OvOptions): Promise<OvResult> {
  return new Promise<OvResult>((resolve, reject) => {
    const ctls: AbortController[] = [];
    const need = Math.max(1, opts.confirmEmpty ?? 1);
    let next = 0, finished = 0, empties = 0, settled = false, last: unknown = new Error('no Overpass server answered');
    // every server has answered or failed and the answer is not good enough: the question has failed
    const giveUp = () => { settled = true; reject(empties > 0 && empties < need ? new Error('Overpass answered empty on too few servers to be believed') : last); };
    const launch = () => {
      if (settled || next >= order.length) return;
      const url = order[next++];
      const ctl = new AbortController();
      ctls.push(ctl);
      const timer = setTimeout(() => ctl.abort(), timeoutMs);
      const hedge = setTimeout(launch, HEDGE);
      fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(ql), headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json', ...headers }, signal: ctl.signal })
        .then(async (r) => {
          if (!r.ok) throw new Error(`Overpass answered ${r.status}`);
          const j = (await r.json()) as OvResult;
          if (!j || !Array.isArray(j.elements)) throw new Error('Overpass answered something else than data');
          const v = opts.check ? opts.check(j) : 'ok';
          if (v === 'bad') throw new Error('Overpass answered without the geometry that was asked for');
          return { j, v };
        })
        .then(({ j, v }) => {
          if (settled) return;
          finished++;
          if (v === 'empty' && ++empties < need) { if (finished >= order.length) giveUp(); else launch(); return; }
          settled = true; for (const c of ctls) if (c !== ctl) c.abort(); resolve(j);
        })
        .catch((e) => {
          if (settled) return;
          last = e; badUntil.set(url, Date.now() + BAD_FOR);
          finished++;
          if (finished >= order.length) giveUp(); else launch();
        })
        .finally(() => { clearTimeout(timer); clearTimeout(hedge); });
    };
    launch();
  });
}

/** Runs an Overpass QL query and answers its JSON. Throws when no server answers (or none answers with what the question needs: see `OvOptions`). */
export function overpass(ql: string, timeoutMs = 75000, headers: Record<string, string> = {}, opts: OvOptions = {}): Promise<OvResult> {
  if (!onlineServices()) return Promise.reject(new OfflineError()); // “Show online map services” is off: nothing is sent
  const hit = inflight.get(ql);
  if (hit) return hit;
  const job = (async () => {
    const release = await slot();
    try {
      const order = [...OVERPASS_SERVERS].sort((a, b) => (badUntil.get(a) ?? 0) - (badUntil.get(b) ?? 0));
      return await hedged(order, ql, timeoutMs, headers, opts);
    } finally { release(); }
  })();
  inflight.set(ql, job);
  const done = () => inflight.delete(ql);
  job.then(done, done);
  return job;
}

/** Forgets which servers were failing (used by tests). */
export const resetOverpass = () => { badUntil.clear(); inflight.clear(); };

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
