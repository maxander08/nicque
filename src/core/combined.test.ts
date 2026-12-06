import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten, sanitizeGraph, setParams } from './graph';
import { MODULES, PIN_SPACING, defaultParams, getDef, paramDefsOf, portPosition } from './registry';
import { dimension, formatUnit, fromBase, parseCombined, parseUnit, siSymbol, toBase, type Term } from './combined';
import { legacyTerms, swapSettings, termSettings } from './modules/combinedkit';
import type { Graph, Params } from './types';
import { isDec, toNumber } from './decimal';

const terms = (s: string): Term[] => {
  const r = parseUnit(s);
  if (!r.ok) throw new Error(r.error);
  return r.terms;
};
const plain = (v: unknown): number => (isDec(v) ? toNumber(v) : (v as number));
const near = (a: unknown, b: number) => { const x = plain(a); return Math.abs(x - b) <= 1e-9 * Math.max(Math.abs(x), Math.abs(b), 1e-300); };

function run(nodes: [string, string, Params?][], wires: [string, string, string, string][] = []) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) {
    const r = connect(g, a, ap, b, bp);
    if (r.error) throw new Error(r.error);
    g = r.graph;
  }
  const e = new Engine(50);
  e.load(flatten(g));
  e.runFor(300);
  return e;
}

/** Convert `text` (an amount and a combined unit) into the combined unit `to` with a Unit Converter set to Combined units. */
function convert(text: string, to: string, extra: Params = {}) {
  const t = terms(to);
  const e = run(
    [['c', 'constant', { kind: 'text', value: text }], ['u', 'actor-unitconv', { group: 'combined', tn: t.length, ...termSettings('t', t), ...extra }]],
    [['c', 'out', 'u', 'in']],
  );
  return { text: e.out('u', 'quantity'), amount: e.out('u', 'amount') as number, unit: e.out('u', 'unit'), e };
}

describe('combined units: reading and writing', () => {
  it('reads every common way of writing a combined unit as the same terms', () => {
    const want = formatUnit(terms('km/s^2'));
    expect(want).toBe('km/s²');
    for (const s of ['km/s²', 'km/s^2', 'km·s^-2', 'km*s⁻²', 'km s^-2', 'km per s^2', 'km/(s·s)', 'km/s/s']) expect(formatUnit(terms(s)), s).toBe(want);
    expect(formatUnit(terms('Nm'))).toBe('N·m');
    expect(formatUnit(terms('N·m'))).toBe('N·m');
    expect(formatUnit(terms('kgm/s2'))).toBe('kg·m/s²');
    expect(formatUnit(terms('mol/(L·s)'))).toBe('mol/(L·s)');
    expect(formatUnit(terms('/s'))).toBe('1/s');
    expect(formatUnit(terms('(m/s)^2'))).toBe('m²/s²');
    expect(formatUnit(terms('m/m'))).toBe('1');
  });

  it('prefers one unit over two: ms is a millisecond, mm a millimetre, min a minute, cd a candela, Pa a pascal', () => {
    for (const [s, want] of [['ms', 'ms'], ['mm', 'mm'], ['min', 'min'], ['cd', 'cd'], ['Pa', 'Pa'], ['kg', 'kg'], ['kWh', 'kWh'], ['µm', 'μm']]) expect(formatUnit(terms(s)), s).toBe(want);
    expect(terms('ms')).toHaveLength(1);
  });

  it('reads an amount with a unit, and an amount alone', () => {
    expect(parseCombined('9.8 m/s²')).toMatchObject({ ok: true, amount: 9.8, terms: terms('m/s^2') });
    expect(parseCombined('5kN·m')).toMatchObject({ ok: true, amount: 5 });
    expect(parseCombined('1.5e3 m')).toMatchObject({ ok: true, amount: 1500 });
    expect(parseCombined('42')).toMatchObject({ ok: true, amount: 42 });
    expect(parseCombined('5 /s')).toMatchObject({ ok: true, amount: 5 });
  });

  it('says what is wrong with text it can’t read', () => {
    for (const s of ['5 xyz', '5 m/', '5 (m', '5 m)', 'km5', '5 m··s']) expect(parseCombined(s).ok, s).toBe(false);
  });

  it('every unit takes every prefix as a term, in any power', () => {
    for (const sym of ['m', 's', 'g', 'N', 'Pa', 'J', 'W', 'Hz', 'V', 'mol', 'A', 'K']) for (const p of ['Q', 'k', 'M', 'c', 'm', 'μ', 'n', 'q']) {
      const t = terms(`${p}${sym}^-3`);
      expect(t, `${p}${sym}`).toEqual([{ prefix: p, unit: sym, exp: -3 }]);
    }
  });

  it('carries an older whole-unit prefix into the matching term of a combined unit', () => {
    const speed = legacyTerms('k', 'km/h')!;
    const footSpeed = legacyTerms('k', 'ft/s')!;
    expect(formatUnit(speed)).toBe('Mm/h');
    expect(near(toBase(1, speed), 1000 / 3.6)).toBe(true);
    expect(formatUnit(footSpeed)).toBe('ft/ms');
    expect(near(toBase(1, footSpeed), 304.8)).toBe(true);
  });
});

describe('combined units: conversion', () => {
  it('converts between units that measure the same thing, in either spelling', () => {
    const cases: [number, string, string, number][] = [
      [1, 'm/s', 'km/h', 3.6], [36, 'km/h', 'm/s', 10], [60, 'mph', 'km/h', 96.56064], [1, 'kn', 'm/s', 1852 / 3600], [100, 'km/h', 'mph', 62.13711922373339],
      [9.80665, 'm/s^2', 'ft/s^2', 32.17404855643044], [1, 'Gal', 'm/s^2', 0.01], [1, 'N·m', 'J', 1], [1, 'N·m', 'kg·m^2/s^2', 1], [1, 'kWh', 'MJ', 3.6],
      [1, 'kg/L', 'g/cm^3', 1], [1000, 'kg/m^3', 'g/mL', 1], [1, 'St', 'm^2/s', 1e-4], [1, 'P', 'Pa·s', 0.1], [1, 'Oe', 'A/m', 1000 / (4 * Math.PI)],
      [1, 'R', 'C/kg', 2.58e-4], [1, 'min^2', 's^2', 3600], [1, 'h', 's', 3600], [1, 'ha', 'm^2', 1e4], [1, 'ft^3', 'in^3', 1728], [1, 'psi', 'kPa', 6.894757293168],
      [1, 'lbf·ft', 'N·m', 1.3558179483314004], [3, 'ms^-1', 'Hz', 3000], [1, 'W·h', 'J', 3600], [1, 'rpm', 'Hz', 1 / 60], [1, 'Mbit/s', 'kB/s', 125],
      [1, 'mol/(L·s)', 'mmol/(m^3·s)', 1e6], [4.184, 'J/g', 'cal/g', 1], [1, 'J/(kg·K)', 'J/(g·°C)', 1e-3], [1, 'GN·m', 'J', 1e9], [1, 'μm/ms', 'mm/s', 1],
      [1, 'kg·m/s^2', 'N', 1], [1, 'lbf·ft', 'J', 0.3048 * 4.4482216152605], [5, '/s', 'Hz', 5], [1, 'Hz', '/min', 60], [2, 'm^2·kg/(s^3·A)', 'V', 2],
    ];
    for (const [amount, from, to, want] of cases) {
      const r = convert(`${amount} ${from}`, to);
      expect(near(r.amount, want), `${amount} ${from} → ${to}: got ${r.amount}, want ${want} (${r.e.nodes.get('u')!.status.message ?? ''})`).toBe(true);
    }
  });

  it('converts through the settings, with any number of units on either side', () => {
    const from = terms('kg·m^2/(s^2·A·K·mol)'), to = terms('g·cm^2/(ms^2·mA·mK·mmol)');
    expect(from).toHaveLength(6);
    const e = run([['u', 'actor-unitconv', { group: 'combined', amount: 2, fn: 6, tn: 6, ...termSettings('f', from), ...termSettings('t', to) }]]);
    const x = toBase(2, from);
    expect(near(e.out('u', 'amount') as number, fromBase(x, to))).toBe(true);
    expect(e.out('u', 'base')).toBe(2);
  });

  it('auto picks the prefix of the first To unit', () => {
    const r = convert('1500000 m/s', 'm/s', { tpre1: 'auto' });
    expect(r.text).toBe('1.5Mm/s');
    expect(convert('0.0000025 s', 's', { tn: 1, tpre1: 'auto' }).text).toBe('2.5μs');
  });

  it('detects what a quantity is when the To unit measures something else, and converts it into SI', () => {
    const e = run([['c', 'constant', { kind: 'text', value: '5 kg' }], ['u', 'actor-unitconv', { group: 'combined' }]], [['c', 'out', 'u', 'in']]);
    expect(e.nodes.get('u')!.status.level).not.toBe('error');
    expect(e.nodes.get('u')!.outputs.unit?.v).toBe('kg');
    expect(e.nodes.get('u')!.outputs.quantity?.v).toBe('5kg');
  });
  it('still reports units that measure different things when both are set by hand', () => {
    const p = { group: 'combined', fn: 1, tn: 1, ...termSettings('f', terms('kg')), ...termSettings('t', terms('m')) };
    const e = run([['u', 'actor-unitconv', p]], []);
    expect(e.nodes.get('u')!.status.message ?? '').toContain('kg');
  });

  it('keeps the temperature scales exact on their own, and as differences inside a combination', () => {
    expect(near(convert('25 °C', 'K', { tn: 1 }).amount, 298.15)).toBe(true);
    expect(near(convert('1 J/(kg·K)', 'J/(kg·°C)').amount, 1)).toBe(true);
    expect(near(convert('1 W/(m·K)', 'W/(m·°F)').amount, 5 / 9)).toBe(true);
  });

  it('turns around with Swap', () => {
    const p = { group: 'combined', fn: 2, tn: 3, ...termSettings('f', terms('m/s')), ...termSettings('t', terms('km/(h·s)')) };
    const g = addNode(emptyGraph(), 'actor-unitconv', 0, 0, p, undefined, 'u').graph;
    const swapped = setParams(g, 'u', swapSettings(g.nodes.u.params));
    const sp = swapped.nodes.u.params;
    expect([sp.fn, sp.tn]).toEqual([3, 2]);
    expect([sp.funit1, sp.fpre1, sp.funit2, sp.fpow2, sp.funit3, sp.fpow3]).toEqual(['m', 'k', 'h', -1, 's', -1]);
    expect([sp.tunit1, sp.tunit2, sp.tpow2]).toEqual(['m', 's', -1]);
  });

  it('still converts the ordinary kinds, and no longer lists the ones that became combined units', () => {
    const def = getDef('actor-unitconv', undefined, defaultParams(MODULES.find((m) => m.type === 'actor-unitconv')!))!;
    const choices = paramDefsOf(def, {}).find((p) => p.key === 'group');
    const ids = choices && choices.kind === 'select' ? choices.options.map((o) => o.value) : [];
    expect(ids).toContain('combined');
    for (const gone of ['speed', 'acceleration', 'kinematic', 'dynamic', 'field', 'exposure']) expect(ids).not.toContain(gone);
    const r = run([['u', 'actor-unitconv', { group: 'length', amount: 26.2, from: 'mi', to: 'm', toPrefix: 'k' }]]);
    expect(near(r.out('u', 'amount') as number, 42.1648128)).toBe(true);
  });
});

describe('Combined Quantity module', () => {
  const type = 'qty-combined';

  it('replaces the Speed, Acceleration, Viscosity, Field and Exposure modules', () => {
    const types = MODULES.map((m) => m.type);
    expect(types).toContain(type);
    for (const gone of ['qty-speed', 'qty-acceleration', 'qty-kinematic', 'qty-dynamic', 'qty-field', 'qty-exposure']) expect(types).not.toContain(gone);
    expect(MODULES.find((m) => m.type === type)!.name).toBe('Combined Quantity');
  });

  it('holds any number of units, each with a prefix, a unit and a power', () => {
    for (const n of [1, 2, 3, 7, 25]) {
      const def = getDef(type, undefined, { un: n })!;
      const keys = paramDefsOf(def, { un: n }).map((p) => p.key);
      expect(keys.filter((k) => /^pre\d+$/.test(k))).toHaveLength(n);
      expect(keys.filter((k) => /^unit\d+$/.test(k))).toHaveLength(n);
      expect(keys.filter((k) => /^pow\d+$/.test(k))).toHaveLength(n);
    }
    const defaults = defaultParams(MODULES.find((m) => m.type === type)!);
    expect(defaults.un).toBe(2);
    expect(defaults.unit2).toBe('s');
    expect(defaults.pow2).toBe(-1);
    const converter = getDef('actor-unitconv', undefined, { group: 'combined' })!;
    const converterDefaults = defaultParams(converter, { group: 'combined' });
    expect(converterDefaults.fn).toBe(2);
    expect(converterDefaults.tn).toBe(2);
    expect(converterDefaults.tunit2).toBe('h');
    expect(converterDefaults.tpow2).toBe(-1);
  });

  it('sends out the quantity, amount, first prefix, unit and SI value', () => {
    const e = run([['q', type, { amount: 9.8, un: 2, pre1: 'k', unit1: 'm', pow1: 1, unit2: 's', pow2: -2 }]]);
    expect(e.out('q', 'quantity')).toBe('9.8km/s²');
    expect(e.out('q', 'amount')).toBe(9.8);
    expect(e.out('q', 'prefix')).toBe('k');
    expect(e.out('q', 'unit')).toBe('km/s²');
    expect(e.out('q', 'base')).toBe(9800);
  });

  it('builds s², N·m and 1/s', () => {
    expect(run([['q', type, { amount: 3, un: 1, unit1: 's', pow1: 2 }]]).out('q', 'quantity')).toBe('3s²');
    expect(run([['q', type, { amount: 3, un: 2, unit1: 'N', pow1: 1, unit2: 'm', pow2: 1 }]]).out('q', 'quantity')).toBe('3N·m');
    expect(run([['q', type, { amount: 3, un: 1, unit1: 's', pow1: -1 }]]).out('q', 'quantity')).toBe('3/s');
  });

  it('converts a quantity that arrives into its own units, and feeds another Combined Quantity', () => {
    const e = run(
      [['c', 'constant', { kind: 'text', value: '72 km/h' }], ['a', type, { un: 2, unit1: 'm', pow1: 1, unit2: 's', pow2: -1 }], ['b', type, { un: 2, pre1: 'k', unit1: 'm', pow1: 1, unit2: 'h', pow2: -1 }]],
      [['c', 'out', 'a', 'in'], ['a', 'quantity', 'b', 'in']],
    );
    expect(e.out('a', 'quantity')).toBe('20m/s');
    expect(e.out('b', 'quantity')).toBe('72km/h');
    expect(e.out('b', 'base')).toBe(20);
  });

  it('names both kinds when the quantity that arrives measures something else', () => {
    const e = run([['c', 'constant', { kind: 'text', value: '5 kg' }], ['a', type, {}]], [['c', 'out', 'a', 'in']]);
    expect(e.nodes.get('a')!.status.message ?? '').toMatch(/kg.*m\/s/);
  });

  it('reads old Speed, Acceleration, Viscosity, Field and Exposure modules from saved programs', () => {
    const old = (id: string, t: string, params: Params) => ({ id, type: t, x: 0, y: 0, params });
    const raw: Graph = {
      nodes: {
        s: old('s', 'qty-speed', { amount: 30, prefix: 'none', unit: 'kn' }), a: old('a', 'qty-acceleration', { amount: 2, prefix: 'c', unit: 'Gal' }),
        k: old('k', 'qty-kinematic', { amount: 1, prefix: 'auto', unit: 'St' }), u: old('u', 'actor-unitconv', { group: 'speed', amount: 1, from: 'km/h', to: 'm/s', fromPrefix: 'none', toPrefix: 'none' }),
      },
      edges: {},
    };
    const { graph, problems } = sanitizeGraph(raw, {});
    expect(problems).toEqual([]);
    expect(graph.nodes.s.type).toBe(type);
    const e = new Engine(50);
    e.load(flatten(graph));
    e.runFor(300);
    expect(e.out('s', 'quantity')).toBe('30kn');
    expect(near(e.out('s', 'base') as number, 30 * 1852 / 3600)).toBe(true);
    expect(e.out('a', 'quantity')).toBe('2cGal');
    expect(e.out('k', 'unit')).toBe('St');
    expect(graph.nodes.u.params.group).toBe('combined');
    expect(near(e.out('u', 'amount') as number, 1 / 3.6)).toBe(true);
  });

  it('keeps setting wires on old quantity and converter modules during migration', () => {
    const node = (id: string, type: string, params: Params) => ({ id, type, x: 0, y: 0, params });
    const raw: Graph = {
      nodes: {
        s: node('s', 'qty-speed', { amount: 1, prefix: 'none', unit: 'kn' }),
        p: node('p', 'constant', { kind: 'text', value: 'k' }),
        u: node('u', 'constant', { kind: 'text', value: 'mph' }),
        c: node('c', 'actor-unitconv', { group: 'speed', amount: 1, from: 'm/s', to: 'km/h', fromPrefix: 'none', toPrefix: 'none' }),
        g: node('g', 'constant', { kind: 'text', value: 'speed' }),
        f: node('f', 'constant', { kind: 'text', value: 'ft/s' }),
        fp: node('fp', 'constant', { kind: 'text', value: 'k' }),
        t: node('t', 'constant', { kind: 'text', value: 'km/h' }),
        tp: node('tp', 'constant', { kind: 'text', value: 'k' }),
      },
      edges: {
        sp: { id: 'sp', from: 'p', fromPort: 'out', to: 's', toPort: 'p:prefix', weight: 1, delay: 0, enabled: true },
        su: { id: 'su', from: 'u', fromPort: 'out', to: 's', toPort: 'p:unit', weight: 1, delay: 0, enabled: true },
        cg: { id: 'cg', from: 'g', fromPort: 'out', to: 'c', toPort: 'p:group', weight: 1, delay: 0, enabled: true },
        cf: { id: 'cf', from: 'f', fromPort: 'out', to: 'c', toPort: 'p:from', weight: 1, delay: 0, enabled: true },
        cfp: { id: 'cfp', from: 'fp', fromPort: 'out', to: 'c', toPort: 'p:fromPrefix', weight: 1, delay: 0, enabled: true },
        ct: { id: 'ct', from: 't', fromPort: 'out', to: 'c', toPort: 'p:to', weight: 1, delay: 0, enabled: true },
        ctp: { id: 'ctp', from: 'tp', fromPort: 'out', to: 'c', toPort: 'p:toPrefix', weight: 1, delay: 0, enabled: true },
      },
    };
    const { graph, problems } = sanitizeGraph(raw, {});
    expect(problems).toEqual([]);
    expect(graph.edges.sp.toPort).toBe('p:pre1');
    expect(graph.edges.su.toPort).toBe('p:unit1');
    expect(graph.edges.cg.toPort).toBe('p:legacyGroup');
    expect(graph.edges.cf.toPort).toBe('p:legacyFrom');
    expect(graph.edges.ct.toPort).toBe('p:legacyTo');
    expect(graph.edges.cfp.toPort).toBe('p:legacyFromPrefix');
    expect(graph.edges.ctp.toPort).toBe('p:legacyToPrefix');
    const e = new Engine(50);
    e.load(flatten(graph));
    e.runFor(300);
    expect(e.out('s', 'quantity')).toBe('1kmph');
    expect(e.out('s', 'prefix')).toBe('k');
    expect(near(e.out('s', 'base') as number, 447.04)).toBe(true);
    expect(e.out('c', 'quantity')).toBe('1.09728Mm/h');
  });

  it('every kind of unit can be combined, and every dimension has an SI name', () => {
    expect(siSymbol(dimension(terms('N·m')))).toBe('J');
    expect(siSymbol(dimension(terms('km/h')))).toBe('m/s');
    expect(siSymbol(dimension(terms('kg·m/s²')))).toBe('N');
    expect(siSymbol(dimension(terms('mol/(L·s)')))).toBe('mol/(m³·s)');
    expect(siSymbol(dimension(terms('m/m')))).toBe('1');
  });
});

describe('setting pins sit on one edge, in the order of the settings', () => {
  it('every module puts all of its automatically placed setting pins on one side, left (top for chips)', () => {
    for (const m of MODULES) {
      const forced = new Set(paramDefsOf(m, defaultParams(m)).filter((p) => p.pinSide).map((p) => p.key));
      const d = getDef(m.type, undefined, defaultParams(m))!;
      const sides = new Set((d.paramPins ?? []).filter((p) => !forced.has(p.param!)).map((p) => p.side));
      expect(sides.size, m.type).toBeLessThanOrEqual(1);
    }
  });

  it('Variables keeps the names and starting values of every variable on the left, in order, however many there are', () => {
    for (const vc of [1, 2, 5, 12]) {
      const params = { vc };
      const d = getDef('logic-variables', undefined, params)!;
      const pins = (d.paramPins ?? []).map((p) => p.param);
      expect(pins).toEqual(Array.from({ length: vc }, (_, i) => [`vn${i + 1}`, `vv${i + 1}`]).flat());
      expect(new Set((d.paramPins ?? []).map((p) => p.side))).toEqual(new Set(['left']));
      const node = { id: 'n', type: 'logic-variables', x: 0, y: 0, params };
      const ys = d.inputs.filter((p) => p.side === 'left').map((p) => portPosition(node, d, p.id, 'in')!.y);
      expect(ys).toEqual([...ys].sort((a, b) => a - b));
      for (let i = 1; i < ys.length; i++) expect(ys[i] - ys[i - 1]).toBeGreaterThanOrEqual(PIN_SPACING - 0.001);
    }
  });

  it('the outputs of variables and branches stay on one side too', () => {
    const v = getDef('logic-variables', undefined, { vc: 6 })!;
    expect(new Set(v.outputs.map((p) => p.side))).toEqual(new Set(['right']));
    const f = getDef('logic-if', undefined, { bn: 4 })!;
    expect(new Set(f.outputs.filter((p) => /^o\d/.test(p.id)).map((p) => p.side))).toEqual(new Set(['right']));
  });
});
