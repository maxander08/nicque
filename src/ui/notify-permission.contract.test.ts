// Regression guard for the Notify "Request permission" button. The real DOM geometry (inside the inspector, below the status line, same left
// edge, 44 px on touch, one request on a double click) is measured in a browser by docs/redesign/qa/notify-matrix.mjs; this test pins the
// structural causes so the layout cannot drift back to a positioned / transformed / per-instance-patched button.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const read = (f: string) => readFileSync(join(__dirname, f), 'utf8');
const rule = (css: string, sel: string) => css.match(new RegExp(`(^|\\n)${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`))?.[2] ?? '';

describe('Notify permission button layout', () => {
  const css = read('chrome.css');
  const insp = read('Inspector.tsx');
  it('lives in .out-status > .out-status-actions, the single owner of the panel gutter', () => {
    expect(insp).toMatch(/className="out-status"[\s\S]{0,600}className="out-status-actions"[\s\S]{0,300}data-testid="request-permission"/);
  });
  it('is laid out by flow: a column, start-aligned, token gaps and margins, no absolute position or transform', () => {
    const box = rule(css, '.out-status');
    expect(box).toMatch(/display:\s*flex/);
    expect(box).toMatch(/flex-direction:\s*column/);
    expect(box).toMatch(/align-items:\s*flex-start/);
    expect(box).toMatch(/gap:\s*var\(--s-3\)/);
    expect(box).toMatch(/margin:\s*var\(--s-2\) var\(--pad-panel\) var\(--s-3\)/);
    expect(rule(css, '.out-status > .status-line')).toMatch(/margin:\s*0/);
    for (const sel of ['.out-status', '.out-status-actions']) expect(rule(css, sel), sel).not.toMatch(/position:\s*(absolute|fixed)|transform:|translate/);
    expect(rule(css, '.out-status-actions')).toMatch(/flex-wrap:\s*wrap/);
  });
  it('keeps the busy guard and the accessible busy state', () => {
    expect(insp).toMatch(/if \(busy\) return;/);
    expect(insp).toMatch(/disabled=\{busy\} aria-busy=\{busy\}/);
  });
});
