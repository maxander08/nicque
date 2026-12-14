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
const tsx = files.filter((f) => f.endsWith('.tsx') && !f.includes('.test.') && f !== 'ui/kit/kit.tsx' && f !== 'qa.tsx');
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
    const names = [...text('ui/kit/kit.tsx').matchAll(/^export function ([A-Z]\w*)/gm)].map((m) => m[1]);
    expect(names.length).toBeGreaterThan(10);
    for (const n of names) {
      expect(MOTION_CONTRACT[n], n).toBeTruthy();
      expect(MOTION_CONTRACT[n].reduced.length, n).toBeGreaterThan(3);
    }
  });
});

describe('global appearance setting (Reduce Motion)', () => {
  it('defaults to Reduce Motion off', () => {
    expect(DEFAULT_SETTINGS.reduceMotion).toBe(false);
    expect('glass' in DEFAULT_SETTINGS).toBe(false);
  });
  it('sanitises stored values and migrates the old three-way motion choice', () => {
    expect(sanitizeSettings({ motion: 'reduced' }).reduceMotion).toBe(true);
    expect(sanitizeSettings({ motion: 'full' }).reduceMotion).toBe(false);
    expect(sanitizeSettings({ reduceMotion: true, motion: 'full' }).reduceMotion).toBe(true);
    expect(sanitizeSettings({ reduceMotion: 'yes' }).reduceMotion).toBe(false);
  });
  it('migrates a legacy record that still carries the removed glass switch without losing any other preference', () => {
    const legacy = { snap: false, glass: false, reduceMotion: true, minimap: false, pinLabels: true, thirdParty: false, tickMs: 100, speed: 2, language: 'zh-Hant' };
    const out = sanitizeSettings(legacy);
    expect('glass' in out).toBe(false);
    expect(out).toMatchObject({ snap: false, reduceMotion: true, minimap: false, pinLabels: true, thirdParty: false, tickMs: 100, speed: 2 });
    expect(sanitizeSettings({ glass: true })).toEqual(sanitizeSettings({}));
    expect(() => sanitizeSettings({ glass: { nested: 1 }, snap: false })).not.toThrow();
  });
  it('honours either source of reduced motion', () => {
    expect(effectiveReducedMotion(false, false)).toBe(false);
    expect(effectiveReducedMotion(true, false)).toBe(true);
    expect(effectiveReducedMotion(false, true)).toBe(true);
  });
  it('writes the motion policy onto <html> so portals and late-mounted parts inherit it, and never a material attribute', () => {
    applyAppearance({ reduceMotion: true }, false);
    expect(document.documentElement.dataset.motion).toBe('reduced');
    expect(document.documentElement.classList.contains('rm')).toBe(true);
    applyAppearance({ reduceMotion: false }, false);
    expect(document.documentElement.dataset.motion).toBe('full');
    expect(document.documentElement.classList.contains('rm')).toBe(false);
    expect(document.documentElement.hasAttribute('data-glass')).toBe(false);
    applyAppearance({ reduceMotion: false }, true); // system preference alone is enough
    expect(document.documentElement.dataset.motion).toBe('reduced');
    applyAppearance({ reduceMotion: false }, false);
  });
  it('applies the saved motion preference before first paint and no material', () => {
    const html = readFileSync(join(SRC, '..', 'index.html'), 'utf8');
    expect(html).toMatch(/data-motion="full"/);
    expect(html).toMatch(/setAttribute\('data-motion'/);
    expect(html).toMatch(/prefers-reduced-motion: reduce/);
    expect(html).not.toMatch(/data-glass/);
  });
});

describe('Liquid Glass is gone from the active application', () => {
  const active = files.filter((f) => /\.(tsx?|css)$/.test(f) && !f.includes('.test.') && !f.startsWith('i18n/') && !/core\/(data|pantonenames)/.test(f));
  it('has no glass provider, glass attribute, liquid component or glass setting in any source or stylesheet', () => {
    for (const f of active) expect(text(f), f).not.toMatch(/liquid|data-glass|LiquidGlass|\bsettings\.glass\b|\bs\.glass\b/i);
  });
  it('declares no backdrop-filter anywhere (surfaces are opaque)', () => {
    for (const f of files.filter((x) => x.endsWith('.css'))) expect(text(f), f).not.toMatch(/backdrop-filter/);
  });
  it('removed the vendored library directories', () => {
    expect(files.some((f) => f.startsWith('components/ui/') || f.startsWith('glass/') || f.startsWith('ui/glass/'))).toBe(false);
  });
  it('keeps the Tailwind entry exactly once', () => {
    const imports = files.filter((f) => f.endsWith('.css')).flatMap((f) => [...text(f).matchAll(/@import\s+["']tailwindcss["']/g)].map(() => f));
    expect(imports).toEqual(['index.css']);
  });
});

describe('brand copy', () => {
  it('mentions no third-party product as inspiration', () => {
    for (const f of files.filter((x) => /\.(tsx?|md)$/.test(x) && !x.includes('canonical-ui.contract'))) expect(text(f), f).not.toMatch(/NEURO by THIX/i);
  });
});
