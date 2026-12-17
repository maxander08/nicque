import { describe, expect, it } from 'vitest';
import { buildTile, tileCells } from './tiles';

// Path2D is not in jsdom/node: a recording stand-in counts the points that each cell holds.
class FakePath { pts = 0; subs = 0; moveTo() { this.subs++; this.pts++; } lineTo() { this.pts++; } closePath() { /* */ } }
(globalThis as unknown as { Path2D: unknown }).Path2D = FakePath;

const sq = (x: number, y: number, s: number) => [x, y, x + s, y, x + s, y + s, x, y + s, x, y];
describe('tile cells', () => {
  const layers = { building: { name: 'building', extent: 4096, features: [
    { type: 3 as const, props: {}, geom: [sq(100, 100, 50)] },
    { type: 3 as const, props: {}, geom: [sq(3000, 3000, 50)] },
    // a polygon with a hole: the outline and the hole must stay in one cell, or the hole would be filled
    { type: 3 as const, props: {}, geom: [sq(2000, 200, 800), sq(2300, 500, 100)] },
  ] } };
  const t = buildTile('14/1/1', 14, 1, 1, layers);
  it('keeps every ring and every point', () => {
    const cells = tileCells(t, 'poly', 'building');
    expect(cells.reduce((n, c) => n + (c.path as unknown as FakePath).subs, 0)).toBe(4);
    expect(cells.reduce((n, c) => n + (c.path as unknown as FakePath).pts, 0)).toBe(20);
  });
  it('splits far-apart features into cells with their own boxes', () => {
    const cells = tileCells(t, 'poly', 'building');
    expect(cells.length).toBeGreaterThanOrEqual(3);
    const small = cells.find((c) => c.x0 === 100)!;
    expect([small.x1, small.y0, small.y1]).toEqual([150, 100, 150]);
  });
  it('a polygon and its hole share a cell', () => {
    const cell = tileCells(t, 'poly', 'building').find((c) => c.x0 === 2000)!;
    expect((cell.path as unknown as FakePath).subs).toBe(2);
  });
  it('an ungrouped layer is one cell', () => {
    expect(tileCells(t, 'poly', 'building', false)).toHaveLength(1);
  });
});
