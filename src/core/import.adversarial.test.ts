// QA: adversarial / malformed input for program import (JSON and share codes).
// Importing must never throw: every bad input has to come back as a ParseResult with an error or repaired data.
import { describe, expect, it } from 'vitest';
import { deflateSync, strToU8 } from 'fflate';
import { decodeShare, encodeShare, newProject, parseProjectJSON, validateProject } from './project';
import { crc32 } from './util';

/** Build a syntactically valid share code around arbitrary JSON text. */
function shareOf(json: string): string {
  const bytes = deflateSync(strToU8(json));
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  const payload = btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `NS1.${payload}.${crc32(payload).toString(16).padStart(8, '0')}`;
}

describe('share code import never throws', () => {
  const payloads = ['null', '0', '"x"', 'true', '[]', '[1,2]', '{}', '{"N":null,"E":null}', '{"N":[null,1,[]],"E":[[]]}', '{"C":[null]}', '{"C":[1,"a"]}', '{"C":{}}', '{"n":123}'];
  for (const j of payloads) {
    it(`decoded JSON ${j}`, () => {
      const r = decodeShare(shareOf(j));
      expect(r.error !== undefined || r.project !== undefined).toBe(true);
    });
  }
  it('garbage, truncated and empty codes are rejected with a message', () => {
    for (const c of ['', 'NS1', 'NS1..', 'NS1.!!!.00000000', 'NS2.abc.00000000', 'hello', 'NS1.abc.zzzzzzzz', 'NS1.AAAA.00000000']) {
      const r = decodeShare(c);
      expect(r.project).toBeUndefined();
      expect(typeof r.error).toBe('string');
    }
  });
  it('round-trips a real program', () => {
    const p = newProject('Round trip ✓');
    const r = decodeShare(encodeShare(p));
    expect(r.error).toBeUndefined();
    expect(r.project?.name).toBe('Round trip ✓');
  });
});

describe('JSON import never throws', () => {
  const base = { format: 'nicque', version: 1 };
  const inputs: [string, unknown][] = [
    ['null graph nodes', { ...base, graph: { nodes: null, edges: {} } }],
    ['array graph nodes', { ...base, graph: { nodes: [], edges: [] } }],
    ['null edges', { ...base, graph: { nodes: {}, edges: null } }],
    ['null node entries', { ...base, graph: { nodes: { a: null, b: 5, c: 'x' }, edges: { e: null, f: 7 } } }],
    ['negative / NaN version', { ...base, version: -1, graph: { nodes: {}, edges: {} } }],
    ['string version', { ...base, version: '1', graph: { nodes: {}, edges: {} } }],
    ['compounds not an object', { ...base, graph: { nodes: {}, edges: {} }, compounds: 5 }],
    ['compound entries null', { ...base, graph: { nodes: {}, edges: {} }, compounds: { a: null } }],
  ];
  for (const [label, v] of inputs) {
    it(label, () => {
      const r = validateProject(v);
      expect(r.error !== undefined || r.project !== undefined).toBe(true);
    });
  }
  it('rejects non-JSON text and primitives', () => {
    for (const t of ['', ' ', 'null', '[]', '12', '"nicque"', '{', '\u0000', '{"format":"nicque"}']) {
      const r = parseProjectJSON(t);
      expect(r.project).toBeUndefined();
      expect(typeof r.error).toBe('string');
    }
  });
});

describe('reserved object keys cannot be used as ids', () => {
  const node = (id: string) => ({ id, type: 'constant', x: 10, y: 20, params: {} });
  for (const id of ['__proto__', 'constructor', 'prototype', 'toString', 'hasOwnProperty']) {
    it(`module id "${id}" is skipped, not smuggled into the prototype chain`, () => {
      const r = validateProject({ format: 'nicque', version: 1, graph: { nodes: JSON.parse(`{"${id}": ${JSON.stringify(node(id))}}`), edges: {} } });
      expect(r.error).toBeUndefined();
      const nodes = r.project!.graph.nodes;
      expect(Object.getPrototypeOf(nodes)).toBe(Object.prototype);
      expect(Object.keys(nodes)).not.toContain(id);
      expect(({} as Record<string, unknown>).id).toBeUndefined();
    });
  }
});

describe('share codes cannot smuggle reserved ids', () => {
  it('a "__proto__" node in a share code is dropped', () => {
    const r = decodeShare(shareOf(JSON.stringify({ n: 'x', N: [['__proto__', 'constant', 1, 2, {}], ['ok1', 'constant', 3, 4, {}]], E: [['__proto__', 'ok1', 'out', 'ok1', 'in']] })));
    expect(r.error).toBeUndefined();
    expect(Object.keys(r.project!.graph.nodes)).toEqual(['ok1']);
    expect(Object.getPrototypeOf(r.project!.graph.nodes)).toBe(Object.prototype);
    expect(Object.getPrototypeOf(r.project!.graph.edges)).toBe(Object.prototype);
  });
});
