import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// Layout contract of the settings controls. These tests read the stylesheets, because the properties they protect (who owns a gap,
// which token a control height comes from) are decided there. They guard the regressions the UI audit found:
//   · a loose-paragraph rule out-ranking `.field .doc`, which pinned every helper text against its control (0 px);
//   · single-line fields taking different heights (28 / 30 / 30.8) because each stylesheet set its own;
//   · the Linear Algebra header being laid out by wrapping luck instead of a grid.
const UI = __dirname;
const read = (f: string) => readFileSync(join(UI, f), 'utf8');
const tokens = read('tokens.css');
const system = read('system.css');
const material = read('material.css');
const kit = read('kit/kit.tsx');
const nes = readFileSync(join(UI, '..', 'nes', 'nes.css'), 'utf8');

const rule = (css: string, selector: string) => {
  const i = ('\n' + css).indexOf('\n' + selector + ' {'); // anchored at the start of a line (index in css = index in the prefixed string)
  expect(i, `rule “${selector}” exists`).toBeGreaterThanOrEqual(0);
  return css.slice(i, css.indexOf('}', i + 1));
};

describe('settings-control tokens', () => {
  it('defines one name for every relationship of the control anatomy', () => {
    for (const t of ['--gap-label', '--gap-desc', '--gap-stack', '--gap-field', '--field-h', '--pad-field-x', '--fs-input', '--stepper-w', '--box-size', '--focus-w']) {
      expect(tokens, t).toContain(`${t}:`);
    }
  });
  it('keeps the label gap no larger than the helper gap, and both tighter than the gap between settings', () => {
    const step = (name: string): number => {
      const m = new RegExp(`${name}: var\\(--s-(\\d+)\\)`).exec(tokens);
      expect(m, name).not.toBeNull();
      return Number(m![1]);
    };
    expect(step('--gap-label')).toBeLessThanOrEqual(step('--gap-desc'));
    expect(step('--gap-desc')).toBeLessThan(step('--gap-field'));
  });
  it('raises the field height for touch from the same token', () => {
    expect(tokens).toMatch(/@media \(pointer: coarse\)[\s\S]*--field-h: var\(--ctl-lg\)/);
  });
});

describe('helper text ownership', () => {
  it('lets .field and .port-row own the control ↔ helper gap', () => {
    expect(rule(system, '.field .doc, .field > .doc')).toContain('var(--gap-desc)');
    expect(rule(system, '.port-row > .doc')).toContain('var(--gap-desc)');
  });
  it('never lets the loose-paragraph rule reach helper text that a field or port row owns', () => {
    const loose = system.split('\n').find((l) => l.startsWith('.isec p.doc'));
    expect(loose).toBeDefined();
    expect(loose).toContain(':not(.field > .doc');
    expect(loose).toContain('.port-row > .doc');
  });
  it('does not let a button row inside a field add its own margin', () => {
    expect(rule(system, '.field > .btn-row')).toContain('margin: 0');
  });
});

describe('shared field geometry', () => {
  it('draws every single-line field from the one canonical TextField (28 px, --field-h on desktop)', () => {
    expect(kit).toMatch(/export function TextField\(\{ invalid, size = 'sm'/);
    expect(kit).toMatch(/export function TextArea\(\{ invalid, size = 'sm'/);
  });
  it('lays a number setting out as slider, then one row of field · unit · stepper, from the material layer', () => {
    expect(material).toMatch(/\.num-field \{[^}]*flex-direction: column[^}]*gap: var\(--gap-stack/);
    expect(material).toMatch(/\.num-box > \[data-slot='input'\] \{[^}]*min-width: 0/);
  });
  it('builds slider, checkbox, segmented and stepper from the library, not from pixel rules', () => {
    // The kit consumes @base-ui primitives directly (the vendored Lib* wrappers were removed with Liquid Glass).
    for (const part of ['SliderPrimitive', 'CheckboxPrimitive', 'ToggleGroupPrimitive', 'SwitchPrimitive', 'SelectPrimitive']) expect(kit).toContain(part);
    expect(kit).toMatch(/export function Stepper[\s\S]*size="icon-xs"/);
  });
});

describe('Linear Algebra matrix header', () => {
  it('is a grid with fixed areas for the name, the remove button and the size steppers', () => {
    const head = rule(nes, '.la-head');
    expect(head).toContain('display: grid');
    expect(head).toContain('"name del" "dims dims"');
  });
  it('restyles the node-face stepper only inside the inspector group', () => {
    expect(nes).toMatch(/\.la-dims \.eng-step \{/);
    expect(nes).not.toMatch(/(^|\n)\.eng-step \{/); // the node-face rule stays in index.css
  });
  it('reserves a compact footer row so node-face steppers do not cover the result', () => {
    // Both Engines share one face now (“Engine faces” in nes.css): the footer is the --eng-ctl row kept free at the bottom.
    expect(rule(nes, '.eng-face')).toContain('--eng-ctl: 24px');
    expect(rule(nes, '.eng-face.ctl .eng-split')).toContain('padding-bottom: var(--eng-ctl)');
    expect(rule(nes, '.eng-face > .eng-steps')).toContain('flex-direction: row');
    expect(rule(nes, '.eng-face > .eng-steps .eng-step')).toContain('gap: 0');
    expect(rule(nes, '.eng-face > .eng-steps .eng-g')).toContain('width: 10px');
    expect(rule(nes, '.eng-face > .eng-steps .eng-n')).toContain('min-width: 10px');
  });
});

describe('fonts stay out of the layout layers', () => {
  it('declares no font-family in the token, system or control stylesheets', () => {
    // `font-family: inherit` is not a font declaration: form controls do not inherit the UI font by default, so the material layer
    // must propagate it explicitly. Anything that names a font still belongs to typography.css alone.
    for (const css of [tokens, system, material]) expect(css.replace(/font-family:\s*inherit;?/g, '')).not.toMatch(/font-family\s*:/);
  });
});
