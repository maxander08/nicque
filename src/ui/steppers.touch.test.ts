import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Regression guard for the − / + steppers on touch screens (Variables, If / Else, While, For).
// Two things went wrong on phones and must not come back:
//  1. `:hover` sticks to the last button tapped on a touch screen, leaving it filled in. Hover styling must only apply where hovering exists.
//  2. The touch-size override made the buttons 22×20 with a small radius, so they stopped being circles and crowded the pill's edge.
const read = (rel: string) => readFileSync(join(__dirname, rel), 'utf8');
const index = read('../index.css');
const logic = read('./logic.css');

describe('stepper buttons on touch screens', () => {
  it('only tints a button on :hover inside a (hover: hover) media query', () => {
    const lines = index.split('\n');
    const hoverRules = lines.filter((l) => /\.eng-b:hover/.test(l));
    expect(hoverRules.length).toBeGreaterThan(0);
    for (const l of hoverRules) expect(l, 'unguarded .eng-b:hover').toMatch(/@media \(hover: hover\)\s*\{/);
  });

  it('still gives a pressed look through :active', () => {
    expect(index).toMatch(/\.eng-b:active:not\(:disabled\)\s*\{\s*background/);
  });

  it('keeps the touch-size buttons square and round, and no taller than the inside of the pill', () => {
    const coarse = logic.slice(logic.indexOf('@media (pointer: coarse)'));
    const pill = /\.lg-foot \.eng-step \{[^}]*height: (\d+)px/.exec(coarse);
    const btn = /\.lg-foot \.eng-b \{[^}]*\}/.exec(coarse)?.[0] ?? '';
    const w = /width: (\d+)px/.exec(btn), h = /height: (\d+)px/.exec(btn);
    expect(pill && w && h).toBeTruthy();
    expect(w![1]).toBe(h![1]);
    expect(Number(h![1])).toBeLessThanOrEqual(Number(pill![1]) - 2); // the pill has a 1px border on each side
    expect(btn).toMatch(/border-radius: 50%/);
  });
});
