// Nicque is limited only by the human brain: a number setting never stops at a computer-sized ceiling.
// This file pins that rule for every module, every variant of its settings, the connection settings and the text the app writes about them.
import { describe, expect, it } from 'vitest';
import { MODULES, paramDefsOf, resolveParams, defaultParams } from './registry';
import { fmtBound } from './util';
import { addNode, connect, emptyGraph, flatten, patchEdge } from './graph';
import type { ModuleDef, ParamDef } from './types';
import { Engine } from './engine';

type NumberDef = Extract<ParamDef, { kind: 'number' }>;

/**
 * The only number settings that keep an upper end. Each one is a scale whose meaning ends there: a fraction of 0 to 1 (a level, a probability,
 * a mix), a percentage, a digit base (the symbol set), a picture quality (0 to 1 by definition) or a map zoom (the tile pyramid).
 * Adding a setting to this list is a decision about its meaning, never a way to cap a count, a size, a time or a range.
 */
const CLOSED_SCALES = new Set([
  'sense.onset', 'knowledge.dark', 'knowledge.bright', 'fear.floor', 'fear.alarm', 'memory.remember', 'reward.learn', 'decision.epsilon',
  'audio.volume', 'color.h', 'color.s', 'color.v', 'color.c', 'color.m', 'color.y', 'color.k', 'map.zoom', 'envelope.sustain',
  'actor-fileconv.quality', 'actor-baseconv.from', 'actor-baseconv.to',
]);
/** Settings whose negative lower bound is a meaning (−1 = “all / no limit”), not a limit. */
const SENTINEL_FLOORS = new Set(['str-split.max', 'str-replace.count']);

/** Every number setting of a module, in every variant its selectors can produce. */
function numberSettings(m: ModuleDef): Map<string, NumberDef> {
  const found = new Map<string, NumberDef>();
  const visit = (params: Record<string, unknown>, depth: number) => {
    let defs: ParamDef[] = [];
    try { defs = paramDefsOf(m, params); } catch { return; }
    for (const p of defs) {
      if (p.kind === 'number') found.set(p.key, p);
      if (p.kind === 'select' && depth < 2) for (const o of p.options) visit({ ...params, [p.key]: o.value }, depth + 1);
    }
  };
  visit({}, 0);
  return found;
}

describe('number settings have no upper limit', () => {
  const all = MODULES.map((m) => ({ m, nums: numberSettings(m) }));

  it('finds the number settings', () => {
    expect(all.reduce((n, x) => n + x.nums.size, 0)).toBeGreaterThan(150);
  }, 30000);

  it('every maximum is +∞ except the closed scales', () => {
    const capped: string[] = [];
    for (const { m, nums } of all) for (const [key, p] of nums) if (Number.isFinite(p.max) && !CLOSED_SCALES.has(`${m.type}.${key}`)) capped.push(`${m.type}.${key} (max ${p.max})`);
    expect(capped).toEqual([]);
  });

  it('every closed scale is still a scale: 100 or less', () => {
    for (const { m, nums } of all) for (const [key, p] of nums) if (CLOSED_SCALES.has(`${m.type}.${key}`)) expect(p.max, `${m.type}.${key}`).toBeLessThanOrEqual(100);
  });

  it('a negative lower bound is −∞, or the −1 of “all”', () => {
    const bad: string[] = [];
    for (const { m, nums } of all) for (const [key, p] of nums) {
      if (p.min >= 0 || p.min === -Infinity) continue;
      if (!(p.min === -1 && SENTINEL_FLOORS.has(`${m.type}.${key}`))) bad.push(`${m.type}.${key} (min ${p.min})`);
    }
    expect(bad).toEqual([]);
  });

  it('no setting’s own help text quotes a ceiling', () => {
    const stale = /\b(1 ?000 ?000|1e6|86 ?400 ?000|100 ?000|99 ?999|9 ?999|5 ?000)\b/;
    const hits: string[] = [];
    for (const { m, nums } of all) for (const [key, p] of nums) if (stale.test(p.doc)) hits.push(`${m.type}.${key}: ${p.doc}`);
    expect(hits).toEqual([]);
  });

  it('a slider keeps its usual stretch (span) when the number has no upper limit', () => {
    for (const { m, nums } of all) for (const [key, p] of nums) {
      if (Number.isFinite(p.max) || !p.span) continue;
      expect(p.span[0], `${m.type}.${key}`).toBeLessThan(p.span[1]);
      expect(p.span[1] - p.span[0], `${m.type}.${key}`).toBeLessThanOrEqual(100000);
    }
  });

  it('writes an open end as ∞ and −∞, never as a number or the word Infinity', () => {
    expect(fmtBound(Infinity)).toBe('∞');
    expect(fmtBound(-Infinity)).toBe('−∞');
    for (const { m, nums } of all) for (const [key, p] of nums) {
      const text = `${fmtBound(p.min)} to ${fmtBound(p.max)}`;
      expect(text, `${m.type}.${key}`).not.toMatch(/Infinity|NaN|e\+/);
    }
  });
});

describe('a value far beyond the old ceiling is kept', () => {
  const byType = new Map(MODULES.map((m) => [m.type, m]));
  const keep = (type: string, key: string, value: number, extra: Record<string, unknown> = {}) => {
    const m = byType.get(type)!;
    return resolveParams(m, { ...defaultParams(m, extra), ...extra, [key]: value })[key];
  };
  it('keeps a huge count, time and window', () => {
    expect(keep('pulse', 'max', 3_000_000)).toBe(3_000_000);
    expect(keep('pulse', 'period', 90_000_000)).toBe(90_000_000);
    expect(keep('delay', 'ms', 1e12)).toBe(1e12);
    expect(keep('str-replace', 'count', 5_000_000)).toBe(5_000_000);
    expect(keep('str-split', 'max', 2_000_000)).toBe(2_000_000);
    expect(keep('graph2d', 'xMax', 1e9)).toBe(1e9);
    expect(keep('graph2d', 'xMin', -1e9)).toBe(-1e9);
    expect(keep('array', 'index', -123456)).toBe(-123456);
    expect(keep('engine-algebra', 'digits', 5000)).toBe(5000);
    expect(keep('wave', 'freq', 1e6)).toBe(1e6);
  });
  it('still holds the floors', () => {
    expect(keep('pulse', 'period', 1)).toBe(20);
    expect(keep('str-replace', 'count', -50)).toBe(-1);
    expect(keep('memory', 'capacity', 0)).toBe(1);
  });
  it('still holds the closed scales', () => {
    expect(keep('audio', 'volume', 7)).toBe(1);
    expect(keep('color', 'k', 500, { model: 'cmyk' })).toBe(100);
    expect(keep('actor-baseconv', 'to', 99)).toBe(40);
  });
});

describe('connections have no ceiling on weight or delay', () => {
  it('keeps a weight above 4 and a delay above a day', () => {
    let g = emptyGraph();
    g = addNode(g, 'wave', 0, 0, {}, undefined, 'a').graph;
    g = addNode(g, 'meter', 300, 0, {}, undefined, 'b').graph;
    const r = connect(g, 'a', 'out', 'b', 'in');
    expect(r.error).toBeUndefined();
    const id = Object.keys(r.graph.edges)[0];
    const next = patchEdge(r.graph, id, { weight: 12.5, delay: 200_000_000 });
    expect(next.edges[id].weight).toBe(12.5);
    expect(next.edges[id].delay).toBe(200_000_000);
    const low = patchEdge(next, id, { weight: -3, delay: -5 });
    expect(low.edges[id].weight).toBe(0);
    expect(low.edges[id].delay).toBe(0);
    const e = new Engine(50);
    e.load(flatten(next));
    e.runFor(100);
  });
});
