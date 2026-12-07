import { afterEach, describe, expect, it } from 'vitest';
import { compileCondition, evaluateExpr, testCondition } from './condexpr';
import { fillSetting, setDeclaredVars, splitVars } from './globals';
import { getDef } from './registry';

afterEach(() => setDeclaredVars([]));

const env = (values: Record<string, unknown>) => ({
  lookup: (name: string) => name in values ? { found: true, value: values[name] } : { found: false, value: undefined },
});

describe('condition expressions', () => {
  it('uses exact decimal arithmetic, comparisons, and boolean operators', () => {
    const r = evaluateExpr('0.1 + 0.2 == 0.3 && 2^3^2 == 512', env({}));
    expect(r).toMatchObject({ ok: true, value: true });
    expect(testCondition('false or 1 < 2 and not (3 == 4)', env({}))).toEqual({ holds: true });
  });

  it('reads named values, text operators, and functions', () => {
    const r = evaluateExpr('score * 2 == 10 and name contains "icq" and len(name) == 6', env({ score: 5, name: 'Nicque' }));
    expect(r).toMatchObject({ ok: true, value: true });
  });

  it('returns false for a missing name and a useful error for malformed input', () => {
    expect(testCondition('missing > 0', env({}))).toEqual({ holds: false });
    expect(compileCondition('true &&').ok).toBe(false);
    expect(evaluateExpr('globalThis.process.exit()', env({}))).toMatchObject({ ok: false });
  });
});

describe('global variables in settings', () => {
  it('recognizes complete variable names without matching longer words or function calls', () => {
    setDeclaredVars(['score', 'player']);
    const source = 'score + scoreboard + player.name + max(score, 0)';
    const pieces = splitVars(source, undefined, ['score', 'player']);
    expect(pieces.filter((p) => p.variable).map((p) => p.text)).toEqual(['score', 'player', 'score']);
    expect(pieces.map((p) => p.text).join('')).toBe(source);
  });

  it('fills number expressions and inserts variable values into text', () => {
    setDeclaredVars(['score']);
    const lookup = (name: string) => name === 'score' ? { found: true, value: 7 } : { found: false, value: undefined };
    const factor = getDef('mul')!.params.find((p) => p.key === 'factor')!;
    const value = getDef('constant')!.params.find((p) => p.key === 'value')!;
    // only a name the user referenced is filled in; a name that merely matches stays as typed
    expect(fillSetting(factor, 'score * 2 + 1', lookup, { _ref: { factor: ['score'] } })).toBe(15);
    expect(fillSetting(value, 'Score: score', lookup, { _ref: { value: ['score'] } })).toBe('Score: 7');
    expect(fillSetting(factor, 'score * 2 + 1', lookup, {})).toBeUndefined();
    expect(fillSetting(value, 'Score: score', lookup, {})).toBeUndefined();
  });
});
