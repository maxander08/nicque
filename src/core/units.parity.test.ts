// The Unit Converter and Combined Quantity must offer, and convert correctly, every unit the repo knows: the core table, the
// converter's own units and every specialist unit of the Quantities modules (Réaumur, fathoms, statvolts …).
import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { addNode, connect, emptyGraph, flatten } from './graph';
import { ALL_UNITS, NICHE_UNITS, PREFIXES, QUANTITIES, UNITS, fmtQuantity, fromBase, parseQuantity, toBase } from './quantities';
import { CONV_BY_SYM, CONV_GROUPS, CONV_UNITS, cFromBase, cToBase, parseConv } from './units';
import { TERM_UNITS, dimension, formatUnit, fromBase as combinedFromBase, parseCombined, parseUnit, toBase as combinedToBase, type Term } from './combined';
import { termSettings } from './modules/combinedkit';
import type { Graph, Params } from './types';
import { zhHans } from '../i18n/zh-Hans';
import { zhHant } from '../i18n/zh-Hant';

const near = (a: number, b: number, rel = 1e-9) => Math.abs(a - b) <= rel * Math.max(Math.abs(a), Math.abs(b), 1e-300);
const alias = (sym: string) => (sym === 'NM' ? 'nmi' : sym);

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
const terms = (s: string): Term[] => {
  const r = parseUnit(s);
  if (!r.ok) throw new Error(`${s}: ${r.error}`);
  return r.terms;
};

describe('Unit Converter and Combined Quantity: every unit is there', () => {
  it('the converter lists every unit of the core table and every niche unit, in the group of its kind, once', () => {
    for (const u of ALL_UNITS) {
      const c = CONV_BY_SYM.get(alias(u.sym));
      expect(c, `${u.sym} is missing from the Unit Converter`).toBeDefined();
      expect(c!.group, u.sym).toBe(u.group);
    }
    const syms = CONV_UNITS.map((u) => u.sym);
    expect(new Set(syms).size).toBe(syms.length);
    for (const g of CONV_GROUPS) expect(new Set(g.units).size, g.id).toBe(g.units.length);
    for (const g of CONV_GROUPS) expect(g.units.every((s) => CONV_BY_SYM.get(s)!.group === g.id), g.id).toBe(true);
  });

  it('every unit has the size, and the zero, that the Quantities modules give it', () => {
    for (const u of ALL_UNITS) {
      const c = CONV_BY_SYM.get(alias(u.sym))!;
      expect(near(c.factor, u.factor, 1e-12), `${u.sym} factor ${c.factor} vs ${u.factor}`).toBe(true);
      expect(near(c.offset ?? 0, u.offset ?? 0, 1e-12), `${u.sym} offset`).toBe(true);
    }
  });

  it('every unit in every group converts into every other unit of its group, and back', () => {
    for (const g of CONV_GROUPS) {
      for (const a of g.units) for (const b of g.units) {
        const x = 12.5;
        const base = cToBase(x, '', a);
        const y = cFromBase(base, '', b);
        expect(Number.isFinite(y), `${a} → ${b}`).toBe(true);
        expect(near(cFromBase(cToBase(y, '', b), '', a), x, 1e-9), `${a} → ${b} → ${a}`).toBe(true);
        // the Quantities modules compute the same value
        const ua = ALL_UNITS.find((u) => u.sym === alias(a)), ub = ALL_UNITS.find((u) => u.sym === alias(b));
        if (ua && ub) expect(near(y, fromBase(toBase(x, '', a), '', b), 1e-9), `${a} → ${b}`).toBe(true);
      }
    }
  });

  it('every unit is a term of a combined unit, or is built from terms that add up to it', () => {
    const term = new Set(TERM_UNITS.map((u) => u.sym));
    // rad/s and °/s count the radian as a unit of its own in a combination, so they are not the same kind as Hz there
    const separateAngle = new Set(['rad/s', '°/s']);
    for (const u of CONV_UNITS) {
      if (term.has(u.sym)) {
        const t = terms(u.sym);
        expect(t, u.sym).toEqual([{ prefix: '', unit: u.sym, exp: 1 }]);
        continue;
      }
      const t = terms(u.sym);
      expect(t.length, `${u.sym} reads as something`).toBeGreaterThan(0);
      if (!separateAngle.has(u.sym)) {
        expect(near(combinedToBase(1, t) - (t.length === 1 && t[0].exp === 1 ? (CONV_BY_SYM.get(t[0].unit)?.offset ?? 0) : 0), u.factor, 1e-9), `${u.sym} is built to the right size`).toBe(true);
        const sibling = TERM_UNITS.find((x) => x.group === u.group)!;
        expect(dimension(t).join(), `${u.sym} measures the same thing as ${sibling.sym}`).toBe(dimension([{ prefix: '', unit: sibling.sym, exp: 1 }]).join());
      }
    }
  });

  it('every temperature scale reads and writes as a combined unit', () => {
    for (const s of ['K', '°C', '°F', '°Ra', '°Ré', '°De', '°N', '°Rø']) {
      const t = terms(s);
      expect(formatUnit(t)).toBe(s);
      expect(near(combinedToBase(100, t), toBase(100, '', s), 1e-12), s).toBe(true);
      expect(near(combinedFromBase(combinedToBase(100, t), t), 100, 1e-12), s).toBe(true);
    }
  });

  it('the square degree is a solid angle that converts with the steradian', () => {
    const r = parseCombined('1deg²');
    expect(r.ok && r.terms).toEqual([{ prefix: '', unit: 'deg²', exp: 1 }]);
    expect(near(combinedToBase(1, terms('deg²')), (Math.PI / 180) ** 2)).toBe(true);
    expect(dimension(terms('deg²')).join()).toBe(dimension(terms('sr')).join());
    expect(formatUnit(terms('deg²'))).toBe('deg²');
    expect(formatUnit(terms('(deg²)²'))).toBe('(deg²)²');
    expect(terms('deg^2/s')).toEqual([{ prefix: '', unit: 'deg²', exp: 1 }, { prefix: '', unit: 's', exp: -1 }]);
  });
});

describe('Unit Converter and Combined Quantity: reading what the Quantities modules write', () => {
  it('every prefix + unit a Quantities module can write is read back with the same value by the converter', () => {
    for (const q of QUANTITIES) for (const s of q.units) for (const p of ['', ...PREFIXES.map((x) => x.sym)]) {
      const text = fmtQuantity(1.5, p, s);
      // n + mi is written nmi, which the Unit Converter has always read as the nautical mile (the Quantities modules offer NM for it)
      if (text === '1.5nmi') continue;
      const a = parseQuantity(text, q.group), b = parseConv(text, q.group);
      expect(a.ok, text).toBe(true);
      expect(b.ok, `${text} (${q.id}) is not read by the Unit Converter`).toBe(true);
      if (a.ok && b.ok && a.q && b.q) {
        expect(b.q.group, text).toBe(a.q.group);
        expect(near(b.q.base, a.q.base, 1e-9), `${text}: ${b.q.base} vs ${a.q.base}`).toBe(true);
      }
    }
  });

  it('every unit a Quantities module offers is read by Combined Quantity with the same value', () => {
    const bad: string[] = [];
    for (const q of QUANTITIES) for (const s of q.units) {
      // a unit that holds a power or a division (ft³, rad/s) is a combination here: a prefix on it reads as a prefix on its first unit
      if (/[/²³·]/.test(s)) continue;
      for (const p of ['', 'k', 'm', 'μ', 'M']) {
        const text = fmtQuantity(1.5, p, s);
        const a = parseQuantity(text, q.group);
        const b = parseCombined(text);
        if (!a.ok || !a.q) continue;
        // a spelling that fits two units (min, kat, mph) is settled by the module reading it; Combined Quantity has no module to ask
        const free = parseQuantity(text);
        if (!free.ok || !free.q || free.q.prefix !== a.q.prefix || free.q.unit !== a.q.unit) continue;
        if (!b.ok || !b.terms) { bad.push(`${text}: not read`); continue; }
        if (!near(combinedToBase(b.amount, b.terms), a.q.base, 1e-9)) bad.push(`${text}: ${formatUnit(b.terms)} ${combinedToBase(b.amount, b.terms)} vs ${a.q.base}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('a prefix on a unit that takes none (kft, kgf, k°Ré) is read as the Quantities modules read it', () => {
    const t = parseConv('1kft', 'length');
    expect(t.ok && t.q && near(t.q.base, 304.8)).toBe(true);
    const c = parseCombined('1kft');
    expect(c.ok && c.terms && near(combinedToBase(c.amount, c.terms), 304.8)).toBe(true);
    // the plain readings are not disturbed
    expect(parseConv('5min', 'time')).toMatchObject({ ok: true, q: { unit: 'min', group: 'time' } });
    expect(parseConv('5min', 'length')).toMatchObject({ ok: true, q: { prefix: 'm', unit: 'in', group: 'length' } }); // as the Length module reads it
    expect(parseConv('5in', 'length')).toMatchObject({ ok: true, q: { unit: 'in', group: 'length' } });
    expect(terms('min')).toEqual([{ prefix: '', unit: 'min', exp: 1 }]);
  });

  it('NM, H2O and the other plain-keyboard spellings are read', () => {
    expect(parseConv('2NM', 'length')).toMatchObject({ ok: true, q: { unit: 'nmi', base: 3704 } });
    const h = parseConv('1inH2O', 'pressure');
    expect(h.ok && h.q && near(h.q.base, 249.08891)).toBe(true);
    expect(terms('mH2O')).toEqual([{ prefix: '', unit: 'mH₂O', exp: 1 }]);
    expect(terms('NM')).toEqual([{ prefix: '', unit: 'nmi', exp: 1 }]);
  });
});

describe('Unit Converter and Combined Quantity: the temperature scales', () => {
  const convert = (amount: number, from: string, to: string) =>
    run([['u', 'actor-unitconv', { group: 'temperature', amount, from, to }]]).out('u', 'amount') as number;

  it('the Unit Converter converts to and from Réaumur, Delisle, Newton, Rømer and Rankine', () => {
    expect(near(convert(100, '°C', '°Ré'), 80)).toBe(true);
    expect(near(convert(0, '°C', '°Ré'), 0)).toBe(true);
    expect(near(convert(80, '°Ré', '°C'), 100)).toBe(true);
    expect(near(convert(80, '°Ré', 'K'), 373.15)).toBe(true);
    expect(near(convert(80, '°Ré', '°F'), 212)).toBe(true);
    expect(near(convert(100, '°C', '°De'), 0)).toBe(true);
    expect(near(convert(0, '°C', '°De'), 150)).toBe(true);
    expect(near(convert(100, '°C', '°N'), 33)).toBe(true);
    expect(near(convert(100, '°C', '°Rø'), 60)).toBe(true);
    expect(near(convert(0, '°C', '°Rø'), 7.5)).toBe(true);
    expect(near(convert(0, 'K', '°Ra'), 0)).toBe(true);
    expect(near(convert(32, '°F', '°Ra'), 491.67)).toBe(true);
    expect(near(convert(60, '°Rø', '°Ré'), 80)).toBe(true);
    expect(near(convert(-273.15, '°C', '°Ré'), -218.52)).toBe(true);
  });

  it('every scale appears in the choices of the Unit Converter', () => {
    const g = CONV_GROUPS.find((x) => x.id === 'temperature')!;
    expect(g.units.slice(0, 3)).toEqual(['°C', '°F', 'K']);
    for (const s of ['°Ra', '°Ré', '°De', '°N', '°Rø']) expect(g.units, s).toContain(s);
  });

  it('Combined Quantity converts temperatures in the scales and keeps their zero', () => {
    const t = terms('°Ré');
    const e = run([['c', 'constant', { kind: 'text', value: '100°C' }], ['u', 'actor-unitconv', { group: 'combined', tn: 1, ...termSettings('t', t) }]], [['c', 'out', 'u', 'in']]);
    expect(e.out('u', 'quantity')).toBe('80°Ré');
    const q = run([['q', 'qty-combined', { amount: 80, un: 1, unit1: '°Ré', pow1: 1 }]]);
    expect(q.out('q', 'quantity')).toBe('80°Ré');
    expect(near(q.out('q', 'base') as number, 373.15)).toBe(true);
    const f = run([['c', 'constant', { kind: 'text', value: '7.5°Rø' }], ['u', 'actor-unitconv', { group: 'combined', tn: 1, ...termSettings('t', terms('°C')) }]], [['c', 'out', 'u', 'in']]);
    expect(f.out('u', 'quantity')).toBe('0°C');
  });

  it('the older units still read as before', () => {
    expect(UNITS.every((u) => CONV_BY_SYM.has(u.sym))).toBe(true);
    expect(NICHE_UNITS.length).toBeGreaterThan(100);
  });
});

describe('Unit Converter and Combined Quantity: every unit choice is translated', () => {
  it('each unit name and each “<symbol> · <name>” choice has a Simplified and a Traditional Chinese text', () => {
    const missing: string[] = [];
    for (const u of CONV_UNITS) for (const k of [u.name, `${u.sym} · ${u.name}`]) {
      if (!zhHans[k]) missing.push(`zh-Hans: ${k}`);
      if (!zhHant[k]) missing.push(`zh-Hant: ${k}`);
    }
    expect(missing).toEqual([]);
  });
});
