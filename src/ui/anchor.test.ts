// @vitest-environment jsdom
import './test-env';
import { describe, expect, it } from 'vitest';
import { measure, placeMenu, type Box } from './anchor';

const view: Box = { left: 0, top: 0, right: 1000, bottom: 800 };
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, right: left + width, bottom: top + height });

describe('placeMenu: the list is attached to its field', () => {
  it('sits directly under the field, left edges aligned, overlapping the border by a pixel (no gap)', () => {
    const p = placeMenu(box(100, 200, 300, 36), view, 120, 800);
    expect(p.side).toBe('below');
    expect(p.left).toBe(100);
    expect(p.width).toBe(300);
    expect(p.edge).toBe(200 + 36 - 1);
  });
  it('follows the field exactly when it moves (scrolling, resizing, a layout change)', () => {
    const a = placeMenu(box(100, 200, 300, 36), view, 120, 800), b = placeMenu(box(100, 150, 300, 36), view, 120, 800), c = placeMenu(box(60, 150, 340, 36), view, 120, 800);
    expect(a.edge - b.edge).toBe(50);
    expect([c.left, c.width]).toEqual([60, 340]);
  });
  it('is at least as wide as a narrow field, and never wider than the window', () => {
    expect(placeMenu(box(100, 200, 80, 30), view, 100, 800).width).toBe(220);
    expect(placeMenu(box(5, 200, 900, 30), { ...view, right: 360 }, 100, 800).width).toBe(344);
  });
  it('is pulled back inside the right edge of the window instead of being cut off', () => {
    const p = placeMenu(box(900, 200, 90, 30), view, 100, 800);
    expect(p.left + p.width).toBeLessThanOrEqual(1000 - 8);
    expect(p.left).toBeGreaterThanOrEqual(8);
  });
  it('opens upward, still attached, when there is no room below', () => {
    const p = placeMenu(box(100, 740, 300, 36), view, 160, 800);
    expect(p.side).toBe('above');
    expect(p.edge).toBe(800 - (740 + 1)); // its bottom edge is the field's top edge
    expect(p.maxHeight).toBeLessThanOrEqual(740 - 8);
  });
  it('stays below when it fits, and takes the larger side when neither fits (small phone, on-screen keyboard)', () => {
    expect(placeMenu(box(10, 300, 300, 36), view, 160, 800).side).toBe('below');
    const small: Box = { left: 0, top: 0, right: 360, bottom: 300 }; // the keyboard covers the rest of a phone
    const p = placeMenu(box(10, 180, 300, 36), small, 200, 800);
    expect(p.side).toBe('above');
    expect(p.maxHeight).toBeGreaterThanOrEqual(96);
  });
  it('respects a visual viewport that is offset (pinch zoom)', () => {
    const zoomed: Box = { left: 400, top: 300, right: 700, bottom: 600 };
    const p = placeMenu(box(380, 320, 200, 30), zoomed, 100, 800);
    expect(p.left).toBeGreaterThanOrEqual(408);
  });
});

describe('measure: the anchor is read from the document, not remembered', () => {
  it('reports the field’s current rectangle each time and hides the list when the field is scrolled out of its container', () => {
    Object.defineProperty(document.documentElement, 'clientHeight', { value: 800, configurable: true });
    Object.defineProperty(document.documentElement, 'clientWidth', { value: 1000, configurable: true });
    const scroller = document.createElement('div');
    scroller.style.overflowY = 'auto';
    const field = document.createElement('input');
    scroller.appendChild(field);
    document.body.appendChild(scroller);
    let top = 200;
    const rect = (l: number, t: number, w: number, h: number) => ({ left: l, top: t, right: l + w, bottom: t + h, width: w, height: h, x: l, y: t, toJSON() { return this; } }) as DOMRect;
    field.getBoundingClientRect = () => rect(100, top, 300, 36);
    scroller.getBoundingClientRect = () => rect(0, 100, 500, 400);
    Object.defineProperty(scroller, 'clientHeight', { value: 400, configurable: true });
    Object.defineProperty(scroller, 'clientWidth', { value: 500, configurable: true });
    const first = measure(field, 120)!;
    expect(first.hidden).toBe(false);
    expect(first.placement.edge).toBe(200 + 36 - 1);
    top = 160; // the user scrolls: the list moves with the field
    expect(measure(field, 120)!.placement.edge).toBe(160 + 36 - 1);
    top = 700; // scrolled far out of the container: nothing of the field can be seen
    expect(measure(field, 120)!.hidden).toBe(true);
    field.remove();
    expect(measure(field, 120)).toBeNull();
    scroller.remove();
  });
});
