// Contract: every setting of every module is reachable BOTH from the inspector and from a setting pin, with the same label and a pin type that
// matches the setting's data type. Pins are derived from the parameter schema (core/registry.ts settingPin), so this fails the moment a
// setting appears in the inspector without a correctly named and typed pin — or the other way round.
import { describe, expect, it } from 'vitest';
import { MODULES, SETTING_PREFIX, defaultParams, getDef, paramDefsOf } from './registry';

const EXPECT: Record<string, string[]> = { number: ['num', 'any'], select: ['text', 'any'], text: ['text', 'data', 'nes', 'any'], bool: ['bool', 'any'] };

describe('setting pins mirror the inspector settings', () => {
  it('every pinnable setting has one pin, same label, matching data type; pins sit on the optional-input edge', () => {
    const problems: string[] = [];
    const unpinned: string[] = [];
    for (const raw of MODULES) {
      const base = getDef(raw.type)!;
      const m = getDef(raw.type, undefined, defaultParams(base))!;
      const params = paramDefsOf(m, defaultParams(m)) as unknown as { key: string; label: string; kind: string; hidden?: boolean; pin?: boolean; compatibility?: boolean }[];
      const pins = m.inputs.filter((i) => i.id.startsWith(SETTING_PREFIX));
      const labels = new Set<string>();
      for (const p of params) {
        if (p.kind === 'action') continue;
        const pin = pins.find((q) => q.id === SETTING_PREFIX + p.key);
        const expectedPin = !(p.hidden && !p.compatibility) && p.pin !== false;
        if (!pin) { if (expectedPin) problems.push(`${m.type}.${p.key}: no pin`); else unpinned.push(`${m.type}.${p.key}`); continue; }
        if (pin.label !== p.label) problems.push(`${m.type}.${p.key}: pin label “${pin.label}” ≠ setting label “${p.label}”`);
        if (!(EXPECT[p.kind] ?? []).includes(pin.type)) problems.push(`${m.type}.${p.key}: pin type ${pin.type} for a ${p.kind} setting`);
        if (!pin.optional) problems.push(`${m.type}.${p.key}: setting pin must be optional`);
        if (labels.has(pin.label)) problems.push(`${m.type}.${p.key}: duplicate pin label “${pin.label}”`);
        labels.add(pin.label);
      }
    }
    if (unpinned.length) console.log('settings intentionally without a pin:', unpinned.length, unpinned.slice(0, 12).join(', '));
    expect(problems).toEqual([]);
  });
});
