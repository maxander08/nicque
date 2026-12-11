// The Docs layout guidelines (see the header of docs-rhythm.css) as checks: spacing comes from tokens, every token is on the 4px grid.
import { readFileSync } from 'fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./docs-rhythm.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('docs rhythm guidelines', () => {
  it('uses spacing tokens, never raw px, for margin / padding / gap', () => {
    const raw = css.split('\n').filter((l) => /(margin|padding|gap)[a-z-]*:/.test(l) && /\b\d+px\b/.test(l));
    expect(raw).toEqual([]);
  });
  it('keeps every --dx-gap token a multiple of the 4px base unit (var(--s-n))', () => {
    const tokens = [...css.matchAll(/--dx-gap-(\w+):\s*([^;]+);/g)];
    expect(tokens.length).toBe(5);
    for (const [, name, v] of tokens) expect(v.trim(), name).toMatch(/^var\(--s-(2|3|4|6|8)\)$/);
  });
  it('declares one shared measure for prose, lists, notes and callouts', () => {
    expect(css).toMatch(/--dx-measure:\s*72ch/);
    expect(css).toMatch(/\.dx-p, \.dx-ul, \.dx-ol, \.dx-when, \.dx-callout \{ max-width: var\(--dx-measure\)/);
  });
  it('makes the window edge-to-edge on small screens', () => {
    expect(css).toMatch(/@media \(max-width: 900px\)[\s\S]*\.dx-shell \{ border-radius: 0; border: 0; \}/);
  });
});
