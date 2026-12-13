// Design-system drift guards. Static checks over the real source files: they pin the rules that the standardization pass established
// so a later edit cannot quietly bring back a pattern that was removed on purpose. Never touches nodes, NES or computation.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { PANEL, clampPanel, panelMax, panelMin } from './panels';

const root = join(__dirname);
const read = (f: string) => readFileSync(join(root, f), 'utf8');
const shellCss = ['../index.css', // src/index.css — there is no src/ui/index.css
 'gui.css', 'shell.css', 'system.css', 'controls.css', 'glass/glass-shell.css', 'geometry.css', 'views.css', 'standard.css'];
const allShell = () => shellCss.map((f) => [f, read(f)] as const);

describe('toolbar ribbon', () => {
  it('has no vertical separator between groups', () => {
    for (const [f, css] of allShell()) expect(css, f).not.toMatch(/\.tb-group\s*\+\s*\.tb-group::before/);
  });
  it('never scrolls: no scroll overflow on .toolbar, and the compact layout takes over before it can overflow', () => {
    const std = read('standard.css');
    expect(std).toMatch(/\.toolbar\s*\{\s*overflow:\s*visible/);
    expect(read('Chrome.tsx')).toContain("TOOLBAR_COMPACT_QUERY = '(max-width: 999px)'");
  });
});

describe('selected-state treatment', () => {
  it('segmented / language / icon selections have no accent underline arc', () => {
    for (const [f, css] of allShell()) {
      if (f === 'filestages.css') continue;
      expect(css, f).not.toMatch(/\.kr-opt[^{]*:checked[^{]*\{[^}]*inset 0 -\d+px/);
      expect(css, f).not.toMatch(/\.(lang-opt|g-ic|tb-btn)(\.on)?[^{]*\{[^}]*inset 0 -\d+px/);
    }
  });
});

describe('library', () => {
  it('has no numbered section headings', () => {
    for (const [f, css] of allShell()) expect(css, f).not.toMatch(/counter-increment|decimal-leading-zero/);
  });
});

describe('panels', () => {
  it('clamp to a minimum that keeps content intact and a maximum that leaves the workspace its width', () => {
    expect(clampPanel('left', 10, 1440, 0)).toBe(PANEL.libMin);
    expect(clampPanel('right', 10, 1440, 0)).toBe(PANEL.inspMin);
    expect(clampPanel('left', 9999, 1440, 0)).toBe(PANEL.max);
    expect(panelMax('left', 1000, 316)).toBe(Math.max(PANEL.libMin, 1000 - 316 - PANEL.stageMin));
    expect(panelMax('right', 400, 0)).toBe(PANEL.inspMin); // never below the minimum, even in a tiny window
    expect(panelMin('left')).toBe(PANEL.libMin);
  });
  it('use the one Grabber (no second resizer implementation)', () => {
    const app = read('../App.tsx');
    expect(app).toContain("from './ui/Grabber'");
    expect(app).not.toMatch(/className=`?"?resizer/);
  });
});

describe('full-size windows', () => {
  it('open windowed (compact) by default', () => {
    expect(read('WindowSize.tsx')).toMatch(/useState\(true\)/);
    expect(read('standard.css')).toContain('.modal.full.compact');
  });
});

describe('motion', () => {
  it('every transition-bearing standard rule respects the shared reduced-motion tokens', () => {
    const std = read('standard.css');
    expect(std).not.toMatch(/transition:[^;]*\b\d+ms\b/); // durations come from --dur-* tokens only
    expect(read('geometry.css')).toMatch(/prefers-reduced-motion: reduce[\s\S]*--dur-micro/);
  });
});

describe('typography is untouched', () => {
  it('keeps Instrument Sans for the interface and Commit Mono / TT Autonomous for code and nodes', () => {
    const t = read('typography.css');
    expect(t).toMatch(/--ui-sc:[^;]*"Instrument Sans"/);
    expect(t).toMatch(/--code-sc:[^;]*"Commit Mono"/);
    expect(t).toMatch(/--font-sc:[^;]*"TT Autonomous"/);
    for (const f of readdirSync(root).filter((n) => n.endsWith('.css'))) expect(read(f), f).not.toMatch(/Instrument Serif/);
  });
});
