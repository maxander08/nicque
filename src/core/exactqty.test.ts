// Quantities, the Unit Converter and Combined Quantity work on exact decimals: no digit is lost to a double or cut at 12 digits.
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import type { Graph, Params } from './types';
import { isDec, parseDec, toNumber, toPlain, type Dec } from './decimal';
import { ALL_UNITS, autoPrefixDec, fromBaseDec, parseQuantity, toBaseDec } from './quantities';
import { CONV_UNITS, cFromBaseDec, cToBaseDec, parseConv } from './units';
import { dimension, fromBaseDec as combinedFromBase, parseCombined, parseUnit, toBaseDec as combinedToBase, type Term } from './combined';
import { sizeOfFactor, unrecognised } from './exactqty';
import { termSettings } from './modules/combinedkit';

const D = (s: string): Dec => { const r = parseDec(s); if (!r.ok) throw new Error(r.error); return r.dec; };
const P = (d: Dec | null) => toPlain(d!);
const terms = (text: string): Term[] => { const r = parseUnit(text); if (!r.ok) throw new Error(r.error); return r.terms; };

function run(nodes: [string, string, Params?][], wires: [string, string, string, string][] = [], ms = 100) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) { const r = connect(g, a, ap, b, bp); if (r.error) throw new Error(r.error); g = r.graph; }
  const e = new Engine(50); e.load(flatten(g)); e.runFor(ms);
  return e;
}
const text = (e: Engine, id: string, port: string) => { const v = e.out(id, port); return isDec(v) ? toPlain(v) : String(v); };

describe('every unit size is recognised exactly', () => {
  it('has a size for each unit that matches its table value', () => {
    for (const u of [...ALL_UNITS, ...CONV_UNITS]) {
      const s = sizeOfFactor(u.sym, u.factor);
      const v = toNumber(s.k) * Math.PI ** s.pi;
      expect(Math.abs(v - u.factor) <= Math.abs(u.factor) * 1e-14, `${u.sym}: ${u.factor} vs ${v}`).toBe(true);
    }
    expect(unrecognised, 'units whose size could not be read exactly').toEqual([]);
  });
  it('reads fractions as fractions and decimals as decimals', () => {
    expect(P(toBaseDec(D('9'), '', '°Ra'))).toBe('5');
    expect(P(toBaseDec(D('1'), '', 'rpm'))).toBe('0.0166666...');
    expect(P(toBaseDec(D('3600'), '', 'rpm'))).toBe('60');
    expect(P(toBaseDec(D('3600'), '', 'kn'))).toBe('1852');
    expect(P(toBaseDec(D('1'), '', 'ft'))).toBe('0.3048');
    expect(P(toBaseDec(D('1'), '', 'ly'))).toBe('9460730472580800');
  });
});

describe('conversions keep every digit', () => {
  it('multiplies a long amount exactly by an exact size', () => {
    expect(P(toBaseDec(D('1.234567890123456789012345678'), 'k', 'm'))).toBe('1234.567890123456789012345678');
    expect(P(toBaseDec(D('1.234567890123456789012345678'), '', 'ft'))).toBe('0.3762962929096296292909629626544');
    expect(P(toBaseDec(D('123456789012345678901234567890'), '', 'in'))).toBe('3135802440913580244091358024.406');
    expect(P(toBaseDec(D('3'), '', 'ft'))).toBe('0.9144');
    expect(P(toBaseDec(D('1'), '', 'mi'))).toBe('1609.344');
    expect(P(fromBaseDec(D('1609.344'), '', 'ft'))).toBe('5280');
  });
  it('is exact in both directions: a fraction of a size comes back to a whole number', () => {
    for (const unit of ['°F', '°Ra', 'rpm', 'kn', 'bpm', 'dpm', '°De', '°N', '°Rø']) {
      expect(P(fromBaseDec(toBaseDec(D('7'), '', unit)!, '', unit)), unit).toBe('7');
    }
    expect(P(toBaseDec(D('98.6'), '', '°F'))).toBe('310.15');
    expect(P(fromBaseDec(D('310.15'), '', '°C'))).toBe('37');
    expect(P(fromBaseDec(D('373.15'), '', '°F'))).toBe('212');
    expect(P(fromBaseDec(D('373.15'), '', '°Rø'))).toBe('60');
    expect(P(fromBaseDec(D('373.15'), '', '°De'))).toBe('0');
  });
  it('accepts amounts of any size', () => {
    const r = parseQuantity('1e999m');
    expect(r.ok && r.q && P(r.q.baseDec)).toBe('1' + '0'.repeat(999));
    const s = parseQuantity('1e-999m');
    expect(s.ok && s.q && P(s.q.baseDec)).toBe('0.' + '0'.repeat(998) + '1');
  });
  it('writes a result that repeats for ever with its ellipsis, and rounds one whose block is too long to write', () => {
    // 1 m is 1250/381 ft: a block of 42 digits, kept exactly
    const ft = P(fromBaseDec(D('1'), '', 'ft'));
    expect(ft.startsWith('3.28083989501312335958005249343832020997375')).toBe(true);
    expect(ft.endsWith('...')).toBe(true);
    // one pascal in psi has a block of millions of digits: 50 significant digits, rounded once
    expect(P(fromBaseDec(D('1'), '', 'psi'))).toBe('0.00014503773773021681621379787920492387900703044926266');
    expect(P(toBaseDec(D('1'), '', 'Fr'))).toBe('0.00000000033356409519815204957557671447491851179258151984597');
  });
});

describe('conversions that hold π are worked out to 50 significant digits', () => {
  it('has the degree as π/180', () => {
    expect(P(toBaseDec(D('1'), '', '°'))).toBe('0.017453292519943295769236907684886127134428718885417');
    expect(P(toBaseDec(D('180'), '', '°'))).toBe('3.1415926535897932384626433832795028841971693993751');
    expect(P(toBaseDec(D('1'), '', 'rev'))).toBe('6.2831853071795864769252867665590057683943387987502');
    expect(P(toBaseDec(D('1'), '', 'arcsec'))).toBe('0.000004848136811095359935899141023579479759563533023727');
  });
  it('goes there and back to the very same amount', () => {
    for (const unit of ['°', 'arcmin', 'arcsec', 'gon', 'rev', 'rad/s', 'sp', 'deg²', 'Oe', 'pc']) for (const a of ['1', '90', '0.5', '123.456', '7']) {
      expect(P(fromBaseDec(toBaseDec(D(a), '', unit)!, '', unit)), `${a} ${unit}`).toBe(a);
    }
  });
  it('has the parsec as 648000/π au', () => {
    expect(P(toBaseDec(D('1'), '', 'pc'))).toBe('30856775814913672.789139379577964716107319211604092');
  });
});

describe('the Unit Converter and Combined units are exact', () => {
  it('converts with the Unit Converter table', () => {
    expect(P(cToBaseDec(D('26.2'), '', 'mi'))).toBe('42164.8128');
    expect(P(cFromBaseDec(D('42164.8128'), 'k', 'm'))).toBe('42.1648128');
    expect(P(cToBaseDec(D('100'), '', '°C'))).toBe('373.15');
    expect(P(cFromBaseDec(D('373.15'), '', '°F'))).toBe('212');
    const r = parseConv('1.00000000000000000000000001ft', 'length');
    expect(r.ok && r.q && P(r.q.baseDec)).toBe('0.304800000000000000000000003048');
  });
  it('reads a long amount with its combined unit', () => {
    const r = parseCombined('9.80665000000000000000001m/s²');
    expect(r.ok && P(r.dec)).toBe('9.80665000000000000000001');
  });
  it('converts combined units without losing a digit', () => {
    const kmh = combinedToBase(D('1'), terms('km/h'))!;
    expect(P(kmh)).toBe('0.277777...');
    expect(P(combinedFromBase(kmh, terms('km/h')))).toBe('1');
    expect(P(combinedFromBase(combinedToBase(D('120'), terms('km/h'))!, terms('m/s')))).toBe('33.33333...');
    expect(P(combinedToBase(D('1'), terms('kn'))!)).toBe('0.5144444...');
    expect(dimension(terms('km/h')).join()).toBe(dimension(terms('m/s')).join());
  });
});

describe('the modules send out every digit', () => {
  it('Length keeps the digits typed into Amount and converts them exactly', () => {
    const e = run([['q', 'qty-length', { amount: '1.234567890123456789012345', prefix: 'k', unit: 'm' }]]);
    expect(text(e, 'q', 'amount')).toBe('1.234567890123456789012345');
    expect(text(e, 'q', 'quantity')).toBe('1.234567890123456789012345km');
    expect(text(e, 'q', 'base')).toBe('1234.567890123456789012345');
  });
  it('converts a long quantity arriving on the Quantity pin', () => {
    const e = run([['c', 'constant', { kind: 'text', value: '1234.567890123456789012345km' }], ['d', 'qty-length', { prefix: 'c', unit: 'm' }]], [['c', 'out', 'd', 'in']]);
    expect(text(e, 'd', 'quantity')).toBe('123456789.0123456789012345cm');
  });
  it('picks an automatic prefix by every digit of the value, however big or small', () => {
    expect(autoPrefixDec(D('999.9999999999999999999999'))).toBe('');
    expect(autoPrefixDec(D('1000'))).toBe('k');
    expect(autoPrefixDec(D('0.000999'))).toBe('μ');
    expect(autoPrefixDec(D('1e50'))).toBe('Q');
    expect(autoPrefixDec(D('1e-50'))).toBe('q');
  });
  it('Time splits an exact span into hours, minutes, seconds and milliseconds', () => {
    const e = run([['t', 'qty-time', { span: 9600.5 }]]);
    expect([e.out('t', 'hour'), e.out('t', 'minute'), e.out('t', 'second'), e.out('t', 'millisecond')]).toEqual([2, 40, 0, 500]);
    const long = run([['c', 'constant', { kind: 'text', value: '1234567890123456789012345.678 s' }], ['t', 'qty-time', { unit: 's' }]], [['c', 'out', 't', 'in']]);
    expect(text(long, 't', 'amount')).toBe('1234567890123456789012345.678');
  });
  it('Combined Quantity and the Unit Converter keep the digits', () => {
    const p = { amount: '1.00000000000000000000000001', un: 2, ...termSettings('', terms('m/s')) } as Params;
    const e = run([['q', 'qty-combined', p]]);
    expect(text(e, 'q', 'amount')).toBe('1.00000000000000000000000001');
    const u = run([['c', 'constant', { kind: 'text', value: '12345678901234567890.123456789ft' }], ['u', 'actor-unitconv', { group: 'length', from: 'ft', to: 'm', toPrefix: 'none' }]], [['c', 'out', 'u', 'in']]);
    expect(text(u, 'u', 'amount')).toBe('3762962929096296292.9096296292872');
    const nine = run([['u', 'actor-unitconv', { group: 'length', amount: '1.5', from: 'ft', to: 'm', toPrefix: 'none' }]]);
    expect(text(nine, 'u', 'amount')).toBe('0.4572');
  });
  it('a quantity too large for memory fails the module and not the program', () => {
    const e = run([['q', 'qty-length', { amount: '1e3', prefix: 'Q', unit: 'pc' }]]);
    expect(e.nodes.get('q')!.status).not.toBe('error');
  });
});
