import { afterEach, describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { getDef } from '../core/registry';
import type { NodeInst } from '../core/types';
import { setActiveLang } from '../i18n';
import { LogicFace } from './LogicFace';

afterEach(() => setActiveLang('en'));

describe('Logic face localization', () => {
  it.each([
    ['zh-Hans', '变量 1'],
    ['zh-Hant', '變數 1'],
  ] as const)('refreshes cached variable labels after switching to %s', (lang, expected) => {
    const params = { vc: 1, vn1: 'var1', vt1: 'auto', vv1: '0' };
    const node: NodeInst = { id: 'v', type: 'logic-variables', x: 0, y: 0, params };

    // Simulate a runtime view row cached while English was active, then render it after a language switch.
    setActiveLang('en');
    expect(getDef('logic-variables', undefined, params)!.outputs.find((p) => p.id === 'v1')!.label).toBe('Variable 1');
    setActiveLang(lang);
    const def = { ...getDef('logic-variables', undefined, params)!, steppers: undefined };
    const html = renderToStaticMarkup(
      <LogicFace node={node} def={def} view={{ rows: [{ name: 'Variable 1', text: '0', kind: 'num', depth: 0 }], count: 1 }} h={160} ro params={params} />,
    );

    expect(html).toContain(expected);
    expect(html).not.toContain('Variable 1');
  });
});
