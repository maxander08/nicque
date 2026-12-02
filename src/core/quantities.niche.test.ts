import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { MODULES, getDef, paramDefsOf } from './registry';
import { ALL_UNITS, NICHE_UNITS, PREFIXES, QUANTITIES, UNITS, UNIT_BY_SYM, fromBase, parseQuantity, toBase } from './quantities';
import { TERM_UNITS } from './combined';
import { CONV_BY_SYM } from './units';
import type { Graph, Params } from './types';
import { setActiveLang } from '../i18n';
import { zhHans } from '../i18n/zh-Hans';
import { zhHant } from '../i18n/zh-Hant';

const near = (a: number, b: number, digits = 9) => Math.abs(a - b) <= 10 ** -digits * Math.max(1, Math.abs(a), Math.abs(b));

function run(nodes: [string, string, Params?][], wires: [string, string, string, string][] = [], ms = 100) {
  let g: Graph = emptyGraph();
  nodes.forEach(([id, type, p], i) => (g = addNode(g, type, i * 300, 0, p ?? {}, undefined, id).graph));
  for (const [a, ap, b, bp] of wires) {
    const r = connect(g, a, ap, b, bp);
    if (r.error) throw new Error(r.error);
    g = r.graph;
  }
  const e = new Engine(50);
  e.load(flatten(g));
  e.runFor(ms);
  return e;
}

/** Kelvin of a temperature written in another scale. */
const kelvin = (amount: number, unit: string) => toBase(amount, '', unit);

describe('niche units: the table', () => {
  it('has no symbol twice, and none that the core table already uses', () => {
    const syms = ALL_UNITS.map((u) => u.sym);
    expect(new Set(syms).size).toBe(syms.length);
    const core = new Set(UNITS.map((u) => u.sym));
    for (const u of NICHE_UNITS) expect(core.has(u.sym), u.sym).toBe(false);
  });

  it('every unit of every module exists, and each is offered by exactly the module of its kind', () => {
    for (const q of QUANTITIES) {
      expect(new Set(q.units).size, q.id).toBe(q.units.length);
      for (const s of q.units) expect(UNIT_BY_SYM.get(s)?.group, `${q.id}/${s}`).toBe(q.group);
    }
    for (const u of NICHE_UNITS) expect(QUANTITIES.some((q) => q.units.includes(u.sym)), `${u.sym} is offered by no module`).toBe(true);
  });

  it('offers the niche units in the Unit Converter and Combined Quantity tables as well', () => {
    for (const sym of ['°Ra', '°Ré', '°De', '°N', '°Rø', 'fn', 'mo', 'tP', 'a₀', 'Bi', 'statA', 'lbmol', 'Φ₀']) {
      expect(CONV_BY_SYM.has(sym), `Unit Converter/${sym}`).toBe(true);
      expect(TERM_UNITS.some((u) => u.sym === sym), `Combined Quantity/${sym}`).toBe(true);
    }
    expect(CONV_BY_SYM.has('nmi')).toBe(true); // the nautical mile is listed once, as nmi; NM is read as the same unit
    expect(CONV_BY_SYM.has('°F')).toBe(true); // pre-existing converter unit
    expect(TERM_UNITS.some((u) => u.sym === '°F')).toBe(true);
  });

  it('no prefix + unit spelling is read two ways inside one kind of quantity', () => {
    const seen = new Map<string, string>();
    for (const u of ALL_UNITS) for (const p of ['', ...PREFIXES.map((x) => x.sym)]) {
      const text = `${u.group}:${p}${u.sym}`;
      expect(seen.has(text), `${p}${u.sym} (${u.group}) is also ${seen.get(text)}`).toBe(false);
      seen.set(text, `${p}|${u.sym}`);
    }
  });

  it('every module still offers the units it had, first and in the same order', () => {
    const was: Record<string, string[]> = {
      time: ['s', 'min', 'h', 'd', 'a'], length: ['m', 'au', 'pc', 'Å'], mass: ['g', 't', 'u', 'Da'], temperature: ['K', '°C'], pressure: ['Pa', 'bar', 'atm', 'Torr', 'mmHg'],
      energy: ['J', 'eV', 'cal', 'erg'], frequency: ['Hz', 'rpm'], rotation: ['rpm', 'Hz'], force: ['N', 'dyn'], volume: ['L'], flux: ['Wb', 'Mx'], density: ['T', 'G'],
    };
    for (const [id, units] of Object.entries(was)) expect(QUANTITIES.find((q) => q.id === id)!.units.slice(0, units.length), id).toEqual(units);
  });

  it('every module offers a niche unit apart from the ones with nothing to add', () => {
    const bare = QUANTITIES.filter((q) => !q.units.some((s) => NICHE_UNITS.some((n) => n.sym === s))).map((q) => q.id);
    expect(bare).toEqual(['equivalent']);
  });
});

describe('niche units: temperature scales', () => {
  it('Fahrenheit', () => {
    expect(near(kelvin(32, '°F'), 273.15)).toBe(true);
    expect(near(kelvin(212, '°F'), 373.15)).toBe(true);
    expect(near(kelvin(-459.67, '°F'), 0)).toBe(true);
    expect(near(kelvin(98.6, '°F'), 310.15)).toBe(true);
    expect(near(fromBase(373.15, '', '°F'), 212)).toBe(true);
    expect(near(fromBase(300, '', '°F'), 80.33)).toBe(true);
  });
  it('Rankine starts at absolute zero with Fahrenheit-sized degrees', () => {
    expect(kelvin(0, '°Ra')).toBe(0);
    expect(near(kelvin(491.67, '°Ra'), 273.15)).toBe(true);
    expect(near(kelvin(671.67, '°Ra'), 373.15)).toBe(true);
    expect(near(fromBase(1, '', '°Ra'), 1.8)).toBe(true);
  });
  it('Réaumur: water freezes at 0 and boils at 80', () => {
    expect(near(kelvin(0, '°Ré'), 273.15)).toBe(true);
    expect(near(kelvin(80, '°Ré'), 373.15)).toBe(true);
    expect(near(fromBase(310.15, '', '°Ré'), 29.6)).toBe(true);
  });
  it('Delisle: water boils at 0 and freezes at 150, and it falls as it gets hotter', () => {
    expect(near(kelvin(0, '°De'), 373.15)).toBe(true);
    expect(near(kelvin(150, '°De'), 273.15)).toBe(true);
    expect(near(fromBase(273.15, '', '°De'), 150)).toBe(true);
    expect(near(fromBase(373.15, '', '°De'), 0)).toBe(true);
    expect(fromBase(400, '', '°De')).toBeLessThan(fromBase(300, '', '°De'));
    // the prefix scales the amount, whichever way the scale runs
    expect(near(fromBase(toBase(2500, 'm', '°De'), 'm', '°De'), 2500)).toBe(true);
    expect(near(toBase(2500, 'k', '°De'), 373.15 - (2500e3 * 2) / 3)).toBe(true);
  });
  it('Newton: water freezes at 0 and boils at 33', () => {
    expect(near(kelvin(0, '°N'), 273.15)).toBe(true);
    expect(near(kelvin(33, '°N'), 373.15)).toBe(true);
  });
  it('Rømer: water freezes at 7.5 and boils at 60', () => {
    expect(near(kelvin(7.5, '°Rø'), 273.15)).toBe(true);
    expect(near(kelvin(60, '°Rø'), 373.15)).toBe(true);
    expect(near(fromBase(373.15, '', '°Rø'), 60)).toBe(true);
  });
  it('every scale agrees on the fixed points and round-trips', () => {
    for (const s of ['°C', '°F', '°Ra', '°Ré', '°De', '°N', '°Rø', 'K']) {
      for (const k of [0, 77.355, 273.15, 373.15, 5772]) expect(near(toBase(fromBase(k, '', s), '', s), k, 9), `${s} ${k}`).toBe(true);
    }
  });

  it('reads the typographic look-alikes: ℉, ℃ and º as a degree sign', () => {
    expect(parseQuantity('98.6℉', 'temperature')).toMatchObject({ ok: true, q: { unit: '°F', prefix: '' } });
    expect(parseQuantity('98.6 ºF', 'temperature')).toMatchObject({ ok: true, q: { unit: '°F' } });
    expect(parseQuantity('20 ºRé', 'temperature')).toMatchObject({ ok: true, q: { unit: '°Ré' } });
    expect(parseQuantity('20 °Re\u0301', 'temperature')).toMatchObject({ ok: true, q: { unit: '°Ré' } }); // é written as e + combining accent
    expect(parseQuantity('25℃', 'temperature')).toMatchObject({ ok: true, q: { unit: '°C' } });
  });

  it('the Temperature module converts 98.6°F into Celsius, Kelvin and the others', () => {
    const c = (unit: string) => run([['c', 'constant', { kind: 'text', value: '98.6°F' }], ['t', 'qty-temperature', { unit }]], [['c', 'out', 't', 'in']]);
    expect(c('°C').out('t', 'quantity')).toBe('37°C');
    expect(c('K').out('t', 'quantity')).toBe('310.15K');
    expect(c('°Ra').out('t', 'quantity')).toBe('558.27°Ra');
    expect(c('°Ré').out('t', 'quantity')).toBe('29.6°Ré');
    expect(c('°De').out('t', 'quantity')).toBe('94.5°De');
    expect(c('°N').out('t', 'quantity')).toBe('12.21°N');
    expect(c('°Rø').out('t', 'quantity')).toBe('26.925°Rø');
    expect(c('°F').out('t', 'quantity')).toBe('98.6°F');
  });

  it('shows its own amount and the SI value when set to a scale', () => {
    const e = run([['t', 'qty-temperature', { amount: 212, unit: '°F' }]]);
    expect(e.out('t', 'quantity')).toBe('212°F');
    expect(e.out('t', 'amount')).toBe(212);
    expect(e.out('t', 'unit')).toBe('°F');
    expect(e.out('t', 'base')).toBe(373.15);
    expect(run([['t', 'qty-temperature', { amount: 0, unit: '°Ra' }]]).out('t', 'base')).toBe(0);
  });

  it('refuses a unit of another kind with a message that names it', () => {
    const e = run([['c', 'constant', { kind: 'text', value: '5kg' }], ['t', 'qty-temperature', { unit: '°F' }]], [['c', 'out', 't', 'in']]);
    expect(e.nodes.get('t')!.status).toMatchObject({ level: 'error', message: expect.stringMatching(/kg is a unit of mass, not temperature/) });
  });
});

describe('niche units: symbols', () => {
  it('no symbol holds an ASCII digit, which the face would colour as part of the amount', () => {
    for (const u of ALL_UNITS) expect(/\d/.test(u.sym), u.sym).toBe(false);
  });
  it('the subscripted symbols can be typed on a plain keyboard', () => {
    expect(parseQuantity('5inH2O', 'pressure')).toMatchObject({ q: { prefix: '', unit: 'inH₂O' } });
    expect(parseQuantity('2 mmH2O', 'pressure')).toMatchObject({ q: { prefix: 'm', unit: 'mH₂O' } });
    expect(parseQuantity('3a0', 'length')).toMatchObject({ q: { prefix: '', unit: 'a₀' } });
    expect(parseQuantity('4kG0', 'conductance')).toMatchObject({ q: { prefix: 'k', unit: 'G₀' } });
    expect(parseQuantity('5Phi0', 'flux')).toMatchObject({ q: { prefix: '', unit: 'Φ₀' } });
    expect(parseQuantity('5a₀', 'length')).toMatchObject({ q: { prefix: '', unit: 'a₀' } });
  });
});

describe('niche units: other quantities', () => {
  const si = (amount: number, unit: string, prefix = '') => toBase(amount, prefix, unit);
  it('length', () => {
    expect(si(1, 'in')).toBe(0.0254);
    expect(near(si(12, 'in'), si(1, 'ft'))).toBe(true);
    expect(near(si(3, 'ft'), si(1, 'yd'))).toBe(true);
    expect(near(si(1760, 'yd'), si(1, 'mi'))).toBe(true);
    expect(near(si(1, 'ly'), 9.4607304725808e15, 6)).toBe(true);
    expect(near(si(1, 'NM'), 1852)).toBe(true);
    expect(near(si(1, 'ftm'), si(2, 'yd'))).toBe(true);
    expect(near(si(8, 'fur'), si(1, 'mi'))).toBe(true);
    expect(near(si(3, 'mi'), si(1, 'lea'))).toBe(true);
  });
  it('mass', () => {
    expect(near(si(1, 'lb'), 0.45359237)).toBe(true);
    expect(near(si(16, 'oz'), si(1, 'lb'))).toBe(true);
    expect(near(si(14, 'lb'), si(1, 'st'))).toBe(true);
    expect(near(si(1, 'carat'), 2e-4)).toBe(true);
    expect(near(si(2000, 'lb'), si(1, 'ton'))).toBe(true);
    expect(near(si(2240, 'lb'), si(1, 'LT'))).toBe(true);
    expect(near(si(7000, 'gr'), si(1, 'lb'), 6)).toBe(true);
  });
  it('force, pressure, energy and power', () => {
    expect(near(si(1, 'gf', 'k'), 9.80665)).toBe(true); // kgf
    expect(near(si(1, 'psi'), si(1, 'lbf') / 0.0254 ** 2, 6)).toBe(true);
    expect(near(si(1, 'mH₂O', 'm'), 9.80665)).toBe(true); // mmH₂O
    expect(near(si(1, 'Wh', 'k'), 3.6e6)).toBe(true); // kWh
    expect(near(si(1, 'cal', 'k'), 4184)).toBe(true); // kcal
    expect(near(si(1, 'ftlbf'), si(1, 'lbf') * si(1, 'ft'), 8)).toBe(true);
    expect(near(si(1, 'hp'), 745.69987158227, 9)).toBe(true);
    expect(near(si(1, 'VA', 'k'), 1000)).toBe(true);
  });
  it('time, angle and frequency', () => {
    expect(si(1, 'wk')).toBe(604800);
    expect(si(2, 'fn')).toBe(si(4, 'wk'));
    expect(near(si(12, 'mo'), 365.2425 * 86400)).toBe(true);
    expect(near(si(180, '°'), Math.PI)).toBe(true);
    expect(near(si(60, 'arcmin'), si(1, '°'))).toBe(true);
    expect(near(si(3600, 'arcsec'), si(1, '°'))).toBe(true);
    expect(near(si(400, 'gon'), 2 * Math.PI)).toBe(true);
    expect(near(si(1, 'rad/s'), 1 / (2 * Math.PI))).toBe(true);
    expect(near(si(60, 'bpm'), 1)).toBe(true);
  });
  it('volume', () => {
    expect(near(si(1, 'gal'), 0.003785411784)).toBe(true);
    expect(near(si(4, 'qt'), si(1, 'gal'), 6)).toBe(true);
    expect(near(si(128, 'floz'), si(1, 'gal'), 6)).toBe(true);
    expect(near(si(1, 'ft³'), si(1, 'ft') ** 3, 9)).toBe(true);
    expect(near(si(1, 'in³'), si(1, 'in') ** 3, 9)).toBe(true);
    expect(near(si(1, 'cm³'), 1e-6)).toBe(true);
  });

  it('a niche unit takes every prefix and reads back as itself', () => {
    for (const u of NICHE_UNITS) {
      const q = QUANTITIES.find((x) => x.units.includes(u.sym))!;
      for (const p of PREFIXES) {
        const r = parseQuantity(`2.5${p.sym}${u.sym}`, q.group);
        expect(r.ok, `${p.sym}${u.sym}`).toBe(true);
        if (r.ok && r.q) expect([r.q.prefix, r.q.unit, r.q.group]).toEqual([p.sym, u.sym, u.group]);
      }
    }
  });

  it('modules convert between a niche and an SI unit through their pins', () => {
    const e = run([['c', 'constant', { kind: 'text', value: '2lb' }], ['m', 'qty-mass', { prefix: 'none', unit: 'g' }]], [['c', 'out', 'm', 'in']]);
    expect(e.out('m', 'quantity')).toBe('907.18474g');
    const f = run([['c', 'constant', { kind: 'text', value: '1kgf' }], ['n', 'qty-force', { unit: 'N' }]], [['c', 'out', 'n', 'in']]);
    expect(f.out('n', 'quantity')).toBe('9.80665N');
    const t = run([['c', 'constant', { kind: 'text', value: '1.5wk' }], ['d', 'qty-time', { unit: 'd' }]], [['c', 'out', 'd', 'in']]);
    expect(t.out('d', 'quantity')).toBe('10.5d');
    const r = run([['c', 'constant', { kind: 'text', value: '100rad/s' }], ['m', 'qty-rotation', { unit: 'rpm' }]], [['c', 'out', 'm', 'in']]);
    expect(Number.parseFloat(String(r.out('m', 'quantity')))).toBeCloseTo(954.929658551, 6);
  });

  it('the units that already existed read exactly as before', () => {
    expect(parseQuantity('5min', 'time')).toMatchObject({ q: { prefix: '', unit: 'min' } });
    expect(parseQuantity('5cd', 'luminous')).toMatchObject({ q: { prefix: '', unit: 'cd' } });
    expect(parseQuantity('5cd', 'time')).toMatchObject({ q: { prefix: 'c', unit: 'd' } });
    expect(parseQuantity('5ft', 'mass')).toMatchObject({ q: { prefix: 'f', unit: 't' } }); // femto-tonne, as it always was
    expect(parseQuantity('5ft', 'length')).toMatchObject({ q: { prefix: '', unit: 'ft' } });
    expect(parseQuantity('5mph')).toMatchObject({ q: { prefix: '', unit: 'mph' } });
    expect(toBase(25, '', '°C')).toBeCloseTo(298.15, 12);
  });
});

describe('niche units: the modules', () => {
  it('every unit choice is a select option of its module, in the order of the table', () => {
    for (const q of QUANTITIES) {
      const m = MODULES.find((x) => x.type === `qty-${q.id}`)!;
      const unit = paramDefsOf(m, {}).find((p) => p.key === 'unit')!;
      expect(unit.kind).toBe('select');
      if (unit.kind !== 'select') continue;
      const values = unit.options.map((o) => o.value);
      expect(values).toEqual(q.id === 'time' ? ['hms', ...q.units] : q.units);
      for (const o of unit.options) expect(o.label.length, `${q.id}/${o.value}`).toBeLessThan(64);
    }
  });

  it('the Temperature module lists every scale and keeps Kelvin as its default', () => {
    const m = MODULES.find((x) => x.type === 'qty-temperature')!;
    const unit = paramDefsOf(m, {}).find((p) => p.key === 'unit')! as any;
    expect(unit.options.map((o: any) => o.value)).toEqual(['K', '°C', '°F', '°Ra', '°Ré', '°De', '°N', '°Rø']);
    expect(unit.default).toBe('K');
    expect(unit.options.find((o: any) => o.value === '°Ré').label).toBe('°Ré · degree Réaumur');
  });
});

describe('niche units: language', () => {
  const labels = (u: { sym: string; name: string }) => [u.name, `${u.sym} · ${u.name}`];
  it('every unit name and every Unit choice has a Simplified and a Traditional Chinese translation', () => {
    for (const u of NICHE_UNITS) for (const k of labels(u)) {
      expect(zhHans[k], `zh-Hans: ${k}`).toBeTruthy();
      expect(zhHant[k], `zh-Hant: ${k}`).toBeTruthy();
      expect(zhHans[k], k).not.toBe(k);
    }
  });
  it('a choice keeps its symbol and its separator in translation', () => {
    for (const u of NICHE_UNITS) {
      expect(zhHans[`${u.sym} · ${u.name}`].startsWith(`${u.sym} · `)).toBe(true);
      expect(zhHant[`${u.sym} · ${u.name}`].startsWith(`${u.sym} · `)).toBe(true);
    }
  });
  it('the Temperature module shows its scales in Chinese', () => {
    for (const [lang, name] of [['zh-Hans', '兰氏度'], ['zh-Hant', '蘭氏度']] as const) {
      setActiveLang(lang);
      const d = getDef('qty-temperature')!;
      const unit = d.params.find((p) => p.key === 'unit')! as any;
      expect(unit.options.find((o: any) => o.value === '°Ra').label).toBe(`°Ra · ${name}`);
      expect(unit.options.map((o: any) => o.value)).toEqual(['K', '°C', '°F', '°Ra', '°Ré', '°De', '°N', '°Rø']);
    }
    setActiveLang('en');
  });
});
