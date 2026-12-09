// Regression targets from the product audit (A-22): NES must stay exact. These run through the real parser and simplifier;
// nothing here is mocked and no value is produced with floating-point arithmetic.
import { describe, expect, it } from 'vitest';
import * as A from './algebra';

const s = (text: string) => A.show(A.simplify(A.parse(text)));

describe('NES exactness contract (audit A-22)', () => {
  it.each([
    ['3/4+5', '23/4'],
    ['0.1+0.2', '3/10'], // decimal literals are exact rationals: no 0.30000000000000004
    ['0.1+0.2*3', '7/10'],
    ['3/4+x', 'x + 3/4'],
    ['x*x', 'x^2'],
    ['x/x', '1'], // the engine's established symbolic rule
    ['x^2-x^2', '0'],
    ['sqrt(8)', '2*sqrt(2)'],
    ['sqrt(2)*sqrt(2)', '2'],
    ['sin(pi/6)', '1/2'], // special angle evaluated exactly
  ])('%s = %s', (input, expected) => {
    expect(s(input)).toBe(expected);
  });

  it('reports division by zero as an explicit error instead of Infinity or NaN', () => {
    expect(() => s('1/0')).toThrow(A.AlgebraError);
    expect(() => s('1/0')).toThrow(/Division by zero/);
  });

  it('arbitrary-precision integers are exact beyond 2^53', () => {
    expect(s('9007199254740993+2')).toBe('9007199254740995');
    expect(s('2^100')).toBe('1267650600228229401496703205376');
  });
});
