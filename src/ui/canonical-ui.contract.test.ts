// @vitest-environment jsdom
import './test-env';
// Drift guard for the canonical component system. If this fails, a legacy or one-off control has crept back in.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, sanitizeSettings } from '../state/store';
import { MOTION_CONTRACT } from './motion';
import { applyAppearance, effectiveReducedMotion } from './appearance';

const SRC = join(__dirname, '..');
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk(SRC).map((p) => relative(SRC, p).replace(/\\/g, '/'));
const text = (f: string) => readFileSync(join(SRC, f), 'utf8');
const tsx = files.filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && !f.startsWith('components/ui/') && f !== 'ui/glass/kit.tsx' && f !== 'qa.tsx');
// The only specialised exception: the in-face controls of node bodies keep the node world's own established geometry and identity.
const NODE_FACE = new Set(['ui/NodeView.tsx']);

describe('one canonical component layer', () => {
  it('renders no raw <button>, <input>, <select> or <textarea> outside the kit, the library and the node faces', () => {
    const bad: string[] = [];
    for (const f of tsx) {
      if (NODE_FACE.has(f)) continue;
      text(f).split('\n').forEach((line, i) => {
        for (const m of line.matchAll(/<(button|input|select|textarea)\b([^>]*)/g)) {
          if (m[1] === 'input' && /type="file"/.test(m[2])) continue; // invisible: the visible control is a canonical Button
          bad.push(`${f}:${i + 1} <${m[1]}>`);
        }
      });
    }
    expect(bad).toEqual([]);
  });
  it('has no legacy control classes or retired imports in components', () => {
    for (const f of tsx) {
      const t = text(f);
      expect(t, f).not.toMatch(/className="(btn|icon-btn|toggle)(?![\w-])/);
      expect(t, f).not.toMatch(/\bGButton\b|\bGIconButton\b/);
      expect(t, f).not.toMatch(/from ['"][./]*(ui\/)?controls['"]/);
    }
  });
  it('keeps the retired control selectors out of every stylesheet', () => {
    const retired = /\.(kselect|kst|ks|kc|kr|kfile)(-[\w]+)?(?![\w-])|\.num-box input|\.field (select|textarea)/;
    for (const f of files.filter((x) => x.endsWith('.css'))) expect(text(f), f).not.toMatch(retired);
  });
  it('gives every canonical component a motion contract with a reduced-motion rule', () => {
    const names = [...text('ui/glass/kit.tsx').matchAll(/^export function ([A-Z]\w*)/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) {
      expect(MOTION_CONTRACT[n], n).toBeTruthy();
      expect(MOTION_CONTRACT[n].reduced.length, n).toBeGreaterThan(3);
    }
  });
});

describe('global appearance settings', () => {
  it('defaults to Liquid Glass on and Reduce Motion off', () => {
    expect(DEFAULT_SETTINGS.glass).toBe(true);
    expect(DEFAULT_SETTINGS.reduceMotion).toBe(false);
  });
  it('sanitises stored values and migrates the old three-way motion choice', () => {
    expect(sanitizeSettings({ glass: false }).glass).toBe(false);
    expect(sanitizeSettings({ glass: 'no' }).glass).toBe(true);
    expect(sanitizeSettings({ motion: 'reduced' }).reduceMotion).toBe(true);
    expect(sanitizeSettings({ motion: 'full' }).reduceMotion).toBe(false);
    expect(sanitizeSettings({ reduceMotion: true, motion: 'full' }).reduceMotion).toBe(true);
  });
  it('honours either source of reduced motion', () => {
    expect(effectiveReducedMotion(false, false)).toBe(false);
    expect(effectiveReducedMotion(true, false)).toBe(true);
    expect(effectiveReducedMotion(false, true)).toBe(true);
  });
  it('writes both settings onto <html> so portals and late-mounted parts inherit them', () => {
    applyAppearance({ glass: false, reduceMotion: true }, false);
    expect(document.documentElement.dataset.glass).toBe('off');
    expect(document.documentElement.dataset.motion).toBe('reduced');
    applyAppearance({ glass: true, reduceMotion: false }, false);
    expect(document.documentElement.dataset.glass).toBe('on');
    expect(document.documentElement.dataset.motion).toBe('full');
  });
  it('applies the saved appearance before first paint', () => {
    const html = readFileSync(join(SRC, '..', 'index.html'), 'utf8');
    expect(html).toMatch(/data-glass="on"/);
    expect(html).toMatch(/setAttribute\('data-glass'/);
  });
});

describe('brand copy', () => {
  it('mentions no third-party product as inspiration', () => {
    for (const f of files.filter((x) => /\.(tsx?|md)$/.test(x) && !x.includes('canonical-ui.contract'))) expect(text(f), f).not.toMatch(/NEURO by THIX/i);
  });
});
