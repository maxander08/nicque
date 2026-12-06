import type { ModuleDef, ParamDef, Params } from '../types';
import { canon, packDec, toPlain, type Dec } from '../decimal';
import * as D from '../decmath';
import { DecError, toDec } from '../decmath';
import {
  GROUP_BY_ID, PREFIXES, QUANTITIES, UNIT_BY_SYM, autoPrefixDec, fmtAmountDec, fmtQuantityDec, fromBaseDec, parseQuantity, toBaseDec,
  type QuantitySpec,
} from '../quantities';
import { formatDuration, parseDuration } from '../duration';
import { autoPrefixForDec, dimension, fmtCombinedDec, formatUnit, fromBaseDec as combinedFromBase, parseCombined, sameKind, siSymbol, toBaseDec as combinedToBase } from '../combined';
import { defaultTerm, readTerms, termCount, termParams, termsOf } from './combinedkit';
import { inp, num, out, sel, timeParts } from './kit';
import { nesQuantityInput, quantityNes } from '../qtynes';
import { amountParams, faceNumber, readAmount, readSpan } from '../qtyamount';

// The Quantities section. A quantity is an amount of something written <amount><unit>, like 2.5km or 101.325kPa.
// One module per kind of quantity (Time, Length, Pressure …). Each holds an amount, an SI prefix and a unit, and every
// unit takes every prefix. Those three settings are also setting pins on the left edge; the registry sizes the node so
// the pins keep PIN_SPACING between them. All modules share one layout: 1 pin on top, 3 on the bottom, 1 on the right.

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const pow10 = (e: number) => `10${String(e).split('').map((ch) => SUP[ch]).join('')}`;

const NONE = 'none';
const AUTO = 'auto';
const PREFIX_OPTIONS: [string, string][] = [
  [NONE, 'none (×1)'],
  [AUTO, 'auto (best fit)'],
  ...PREFIXES.map((p) => [p.sym, `${p.sym} · ${p.name} (${pow10(p.exp)})`] as [string, string]),
];
const symbolOf = (prefix: string) => (prefix === NONE || prefix === AUTO ? '' : prefix);

const qname = (group: string) => QUANTITIES.find((q) => q.group === group)?.name ?? group;

// Amounts are exact decimals, so no digit is lost to a double or cut at 12 digits (see core/exactqty.ts).
/** A setting (or typed amount) with every digit it has, for module faces. */
const amountChip = (p: Params, key: string): string => {
  const a = key === 'span' ? readSpan(p[key], p[`${key}Nes`]) : readAmount(p[key], p[`${key}Nes`]);
  return a.ok ? faceNumber(a.dec, MAIN_FIT, { extremeOnly: true }).text : String(p[key] ?? '');
};
// What a face writes. The amount keeps every digit unless it is huge or tiny; the line under it (the same quantity in SI) has less room, so it goes
// scientific (NES: 1 × 10³⁰) as soon as it does not fit. A unit with no prefix would then only repeat the unit's name instead.
const MAIN_FIT = 16, SUB_FIT = 12;
const faceText = (amount: Dec, prefix: string, unit: string): string => `${faceNumber(amount, MAIN_FIT, { extremeOnly: true }).text}${prefix}${unit}`;
function subLine(si: Dec, symbol: string, prefix: string, baseSym: string, unit: string, forceSi = false): string {
  const name = UNIT_BY_SYM.get(unit)!.name;
  if (!forceSi && symbol === baseSym) return name;
  const f = faceNumber(si, SUB_FIT, { digits: 6 });
  if (f.sci && prefix === '') return name;
  return `${f.exact ? '=' : '≈'} ${f.text} ${baseSym}`;
}
/** A calculation that fails (a size past the memory of the browser) fails this module, not the program. */
const TOO_LARGE = 'That quantity is too large to hold.';
const guard = (c: { fail: (m: string) => void }, f: () => void) => {
  try { f(); } catch (e) { if (e instanceof DecError || e instanceof RangeError) return c.fail(TOO_LARGE); throw e; }
};

function make(spec: QuantitySpec): ModuleDef {
  const grp = GROUP_BY_ID.get(spec.group)!;
  const unit0 = spec.unit ?? spec.units[0];
  const prefix0 = spec.prefix ?? NONE;
  const unitNames = spec.units.map((s) => `${s} (${UNIT_BY_SYM.get(s)!.name})`).join(', ');
  const several = spec.units.length > 1;

  return {
    type: `qty-${spec.id}`, operands: ['in'], name: spec.name, caption: spec.name, category: 'Quantities', family: 'quantity', size: 'small',
    glyph: symbolOf(prefix0) + unit0, source: true,
    keywords: `quantity unit si prefix amount measure ${spec.words} ${spec.units.join(' ')}`,
    chip: (p) => `${amountChip(p, 'amount')}${symbolOf(String(p.prefix))}${String(p.unit)}`,
    inputs: [
      inp('in', 'Quantity', 'any', `${spec.name} to take in: text like 2.5${spec.units[0]}, or a plain number (an amount in the unit chosen here). It’s converted into the Prefix and Unit set on this module and replaces Amount while connected.`, 'top', true),
    ],
    outputs: [
      out('quantity', 'Quantity', 'text', `The ${spec.name.toLowerCase()} as text, <amount><unit>, for example 2.5${symbolOf(prefix0) || ''}${unit0}.`),
      out('amount', 'Amount', 'num', 'The amount alone, in the prefix and unit shown on the module.'),
      out('prefix', 'Prefix', 'text', 'The SI prefix of the amount, as its symbol (k, m, μ …). It is empty when there is no prefix, and it is the prefix that “auto” picked when Prefix is set to auto.'),
      out('unit', 'Unit', 'text', `The unit with its prefix, as written in the quantity: ${symbolOf(prefix0)}${unit0}.`),
      out('base', 'SI value', 'num', `The same ${spec.name.toLowerCase()} in ${grp.baseName} (${grp.base}), the coherent SI unit. Handy for comparing or calculating with quantities written in different units.`, 'right'),
    ],
    params: [
      ...amountParams(`A number for ${spec.about}, written with the prefix and unit chosen below.`),
      sel('prefix', 'Prefix', prefix0, PREFIX_OPTIONS, 'The SI prefix, a power of ten that goes in front of the unit. Every unit takes all 24 prefixes. “auto” picks the step of 1000 that keeps the amount between 1 and 999.'),
      sel('unit', 'Unit', unit0, spec.units.map((s) => [s, `${s} · ${UNIT_BY_SYM.get(s)!.name}`] as [string, string]), `Which unit the amount is in: ${unitNames}.`),
    ],
    run(c) {
      guard(c, () => {
        const unit = c.str('unit');
        const choice = c.str('prefix');
        let prefix = symbolOf(choice);
        let base: Dec;
        // The amount as given, when no conversion is needed: it then never takes a round trip through the SI value.
        let exact: Dec | undefined;
        if (c.has('in')) {
          const v = nesQuantityInput(c.get('in'));
          if (typeof v === 'string') {
            const r = parseQuantity(v, spec.group);
            if (!r.ok) return c.fail(r.error);
            if (r.q) {
              if (r.q.group !== spec.group) return c.fail(`${r.q.prefix}${r.q.unit} is a unit of ${qname(r.q.group).toLowerCase()}, not ${spec.name.toLowerCase()}. This module takes ${spec.units.join(', ')} (with any prefix).`);
              base = r.q.baseDec;
              if (r.q.unit === unit && r.q.prefix === prefix) exact = r.q.dec;
            } else { base = toBaseDec(r.dec, prefix, unit)!; exact = r.dec; }
          } else {
            const x = toDec(v);
            if (!x) return c.fail('The Quantity pin needs text like 2.5km or a number.');
            base = toBaseDec(x, prefix, unit)!;
            exact = x;
          }
        } else { const a = readAmount(c.str('amount'), c.str('amountNes')); if (!a.ok) return c.fail(a.error); exact = a.dec; base = toBaseDec(exact, prefix, unit)!; }
        if (choice === AUTO) { prefix = autoPrefixDec(fromBaseDec(base, '', unit)!); exact = undefined; }
        const amount = canon(exact ?? fromBaseDec(base, prefix, unit)!);
        const symbol = prefix + unit;
        const text = fmtQuantityDec(amount, prefix, unit);
        const si = canon(base);
        c.emit('quantity', text);
        c.emit('nes', quantityNes(text));
        c.emit('amount', packDec(amount));
        c.emit('prefix', prefix);
        c.emit('unit', symbol);
        c.emit('base', packDec(si));
        c.view({ text: faceText(amount, prefix, unit), symbol, sub: subLine(si, symbol, prefix, grp.base, unit), amount: fmtAmountDec(amount) });
      });
    },
    doc: {
      summary: `Holds ${spec.about} as an amount with a unit, such as 2.5${spec.units[0]}, and converts it between units and SI prefixes.`,
      runtime: `Holds ${spec.about} of Amount, Prefix and Unit, and sends out it as text (<amount><unit>), as the amount alone, as the unit alone and as an SI value in ${grp.baseName} (${grp.base}). Units: ${unitNames}. Every unit takes every SI prefix, q r y z a f p n μ m c d da h k M G T P E Z Y R Q, and “auto” picks the best fit. When the Quantity pin carries a signal, the quantity it holds is converted into the Prefix and Unit chosen here, so the module also works as a converter${several ? ` between ${spec.units.join(', ')}` : ' between prefixes'}. Text is read as <amount><unit>; a plain number is an amount in the unit chosen here.`,
      errors: [
        `A Quantity input in a unit that doesn’t measure ${spec.name.toLowerCase()} gives an error.`,
        'Text that isn’t <amount><unit> (for example “km5”) gives an error.',
      ],
      examples: [
        `${spec.name} Quantity → another ${spec.name} module: convert between units and prefixes.`,
        `${spec.name} SI value → Compare or Math: calculate with it whatever unit it was written in.`,
        `${spec.name} Quantity → Projector: display it as <amount><unit>.`,
      ],
    },
  };
}

// ---- Time ------------------------------------------------------------------------------------------------------
// Time is the one quantity people say in several units at once: 2 hours 40 minutes, not 2.6667 h. So its amount is a
// duration typed as “2 h 40 min”, it is shown that way, and Hours, Minutes, Seconds and Milliseconds come out as separate pins.

const HMS = 'hms';
const NUMBER_TEXT = /^\s*\+?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?\s*$/i;
const MAX_SPAN = 1e40;

function makeTime(spec: QuantitySpec): ModuleDef {
  const grp = GROUP_BY_ID.get(spec.group)!;
  const unitNames = spec.units.map((s) => `${s} (${UNIT_BY_SYM.get(s)!.name})`).join(', ');
  const unitOptions: [string, string][] = [[HMS, 'h · min · s (as you say it)'], ...spec.units.map((s) => [s, `${s} · ${UNIT_BY_SYM.get(s)!.name}`] as [string, string])];
  const read = (seconds: Dec, mode: string, prefix: string): Dec => canon(mode === HMS ? seconds : fromBaseDec(seconds, prefix, mode)!);

  return {
    type: 'qty-time', operands: ['in'], name: 'Time', caption: 'Time', category: 'Quantities', family: 'quantity', size: 'small',
    glyph: 'h:m', source: true,
    keywords: `quantity unit si prefix amount measure ${spec.words} hours minutes seconds milliseconds hrs min sec hms duration span ${spec.units.join(' ')}`,
    chip: (p) => { const span = (() => { const a = readSpan(p.span, p.spanNes); return a.ok ? a.dec : D.ZERO; })(); return String(p.unit) === HMS ? formatDuration(D.toNumber(span), { compact: true }) : fmtQuantityDec(read(span, String(p.unit), symbolOf(String(p.prefix))), symbolOf(String(p.prefix)), String(p.unit)); },
    inputs: [
      inp('in', 'Quantity', 'any', 'A time to take in: text like 2 hrs 40 min, 1h30m, 1:30:00 or 250ms, or a plain number (seconds, or the unit chosen here). It replaces Duration while it’s connected.', 'top', true),
    ],
    outputs: [
      out('quantity', 'Quantity', 'text', 'The time as readable text you can feed to any time setting or Time module: 2h 40min (or 9600s when a single unit is chosen).'),
      out('amount', 'Amount', 'num', 'The whole time as one number in the unit chosen under Show as. With “h · min · s” it’s the total in seconds.'),
      out('prefix', 'Prefix', 'text', 'The SI prefix of the amount, as its symbol (k, m, μ …). It is empty when there is no prefix, and it is the prefix that “auto” picked when Prefix is set to auto.'),
      out('unit', 'Unit', 'text', 'The unit of Amount, with its prefix: s with “h · min · s”.'),
      out('base', 'SI value', 'num', `The same time in ${grp.baseName} (${grp.base}), the coherent SI unit. Handy for comparing or calculating with quantities written in different units.`, 'right'),
      ...timeParts('time'),
    ],
    params: [
      ...amountParams('How long, typed the way you’d say it: 2 h 40 min, 1h30m, 90 s, 1:30:00, 2.5 hours, 1d 4h. A plain number is seconds.', '1', 'Duration', 'span').map((q, i) => (i === 0 ? ({ ...q, duration: true } as ParamDef) : q)),
      sel('prefix', 'Prefix', NONE, PREFIX_OPTIONS, 'The SI prefix for a single unit (m + s = milliseconds). It does nothing with “h · min · s”. “auto” picks the step of 1000 that keeps the amount between 1 and 999.'),
      sel('unit', 'Show as', HMS, unitOptions, `How Quantity and Amount are written: as hours, minutes and seconds together (2h 40min), or in a single unit: ${unitNames}. The Hours, Minutes, Seconds and Milliseconds pins always come out separately, whatever this says.`),
    ],
    // Older programs held an Amount in a Prefix and Unit: keep that time, written the way it was.
    migrate(raw) {
      if (raw.span !== undefined || raw.amount === undefined) return raw; // `amount` is not a setting any more, so only an older program carries it
      const x = toDec(raw.amount);
      const unit = typeof raw.unit === 'string' && UNIT_BY_SYM.get(raw.unit)?.group === 'time' ? raw.unit : 's';
      const prefix = typeof raw.prefix === 'string' && raw.prefix !== AUTO ? symbolOf(raw.prefix) : '';
      const seconds = x ? D.toNumber(toBaseDec(x, prefix, unit)!) : NaN;
      return { ...raw, span: Number.isFinite(seconds) ? Math.min(MAX_SPAN, Math.max(0, seconds)) : 1, unit };
    },
    run(c) {
      guard(c, () => {
        const mode = c.str('unit');
        const choice = c.str('prefix');
        const unit = mode === HMS ? 's' : mode;
        let prefix = mode === HMS ? '' : symbolOf(choice);
        let seconds: Dec;
        if (c.has('in')) {
          const v = nesQuantityInput(c.get('in'));
          if (typeof v === 'string' && !NUMBER_TEXT.test(v)) {
            const r = parseDuration(v, 's');
            if (r.ok) {
              // A plain <amount><unit> (2.5ms, 90min) is read digit for digit; the spoken forms (2h 40min) come out of the duration reader.
              const q = parseQuantity(v, 'time');
              const same = q.ok && q.q && q.q.group === 'time' && Math.abs(q.q.base - r.seconds) <= 1e-9 * Math.max(1, Math.abs(r.seconds));
              seconds = same && q.ok && q.q ? q.q.baseDec : toDec(r.seconds) ?? D.ZERO;
            } else {
              // Prefixed units the spoken form does not cover (ks, μs, ns): the general quantity reader knows them.
              const q = parseQuantity(v, 'time');
              if (q.ok && q.q && q.q.group === 'time') seconds = q.q.baseDec;
              else if (q.ok && q.q) return c.fail(`${q.q.prefix}${q.q.unit} is a unit of ${qname(q.q.group).toLowerCase()}, not time. This module takes ${spec.units.join(', ')} (with any prefix).`);
              else return c.fail(r.error);
            }
          } else {
            const x = toDec(v);
            if (!x) return c.fail('The Quantity pin needs a time like 2h 40min, or a number.');
            seconds = toBaseDec(x, prefix, unit)!;
          }
        } else { const a = readSpan(c.str('span'), c.str('spanNes')); if (!a.ok) return c.fail(a.error); seconds = a.dec; }
        if (D.cmp(seconds, D.ZERO) < 0) return c.fail('A time can’t be negative.');
        if (mode !== HMS && choice === AUTO) prefix = autoPrefixDec(fromBaseDec(seconds, '', unit)!);
        const amount = read(seconds, mode, prefix);
        const symbol = prefix + unit;
        const text = mode === HMS ? formatDuration(D.toNumber(seconds), { compact: true, plain: true }) : fmtQuantityDec(amount, prefix, unit);
        const si = canon(seconds);
        // The clock parts are exact too: the time is rounded to a whole millisecond, then split into hours (which don't wrap at 24), minutes, seconds and milliseconds.
        const ms = BigInt(toPlain(D.round(D.mul(seconds, D.fromInt(1000)))));
        const part = (v: bigint) => packDec(D.fromBigInt(v));
        c.emit('quantity', text);
        c.emit('nes', quantityNes(text));
        c.emit('amount', packDec(amount));
        c.emit('prefix', prefix);
        c.emit('unit', symbol);
        c.emit('base', packDec(si));
        c.emit('hour', part(ms / 3600000n));
        c.emit('minute', part((ms % 3600000n) / 60000n));
        c.emit('second', part((ms % 60000n) / 1000n));
        c.emit('millisecond', part(ms % 1000n));
        c.view({ text: mode === HMS ? text : faceText(amount, prefix, unit), symbol, sub: subLine(si, symbol, prefix, grp.base, unit, mode === HMS), amount: fmtAmountDec(amount) });
      });
    },
    doc: {
      summary: 'Holds a span of time written the way you say it, like 2 hrs 40 min, and gives it out as text, as one number, and as separate hours, minutes and seconds.',
      runtime: 'Type the duration like a sentence (2 h 40 min, 1h30m, 90 s, 1:30:00, 1.5 hours). A plain number is seconds. Show as picks how Quantity and Amount are written: h · min · s (the default, 2h 40min) or a single unit with an optional SI prefix. Hours, Minutes, Seconds and Milliseconds are always separate outputs, split from the whole time (hours don’t wrap at 24), and SI value is the total in seconds. When the Quantity pin has a signal, it replaces Duration: text like 2h 40min or 250ms, or a number in the unit chosen here (seconds with h · min · s). Wire Quantity into any time setting (a Timer’s Duration, a Delay, a Pulse period) to set it from here.',
      errors: [
        'A Quantity input that isn’t a time (text like 5km, or text with a stray word) gives an error that names the problem.',
        'A negative time gives an error, since a span of time is never below zero.',
      ],
      examples: [
        'Time Quantity → Timer Duration pin: a countdown of exactly 2h 40min.',
        'Time Hours, Minutes and Seconds → three Projectors: a readable clock face.',
        'Timer Time → Time Quantity pin: split a running countdown into hours, minutes and seconds.',
      ],
    },
  };
}

// ---- Combined Quantity -----------------------------------------------------------------------------------------------------
// A quantity made of several units multiplied and divided: s², km/s², N·m, kg·m/s², mol/(L·s). It has any number of units, each with
// its own SI prefix, unit and power, so speed, acceleration, torque, viscosity, density and every other derived quantity is one module.

function combinedParams(p: Params): ParamDef[] {
  return [
    ...amountParams('A number, written with the combined unit chosen below.'),
    { ...num('un', 'Units', 2, 1, Infinity, 1, 'How many units are combined: any number, 1 or more. Each one has its own prefix, unit and power, so m/s is two units (m with the power 1 and s with the power −1) and kg·m/s² is three. Removing a unit removes its settings.'), pin: false, hideRange: true },
    ...termParams('', termCount(p.un), 'Unit', defaultTerm, true),
  ];
}

const combined: ModuleDef = {
  type: 'qty-combined', operands: ['in'], name: 'Combined Quantity', caption: 'Combined Quantity', category: 'Quantities', family: 'quantity', size: 'small',
  glyph: 'm/s', source: true,
  keywords: 'quantity unit units combined compound derived product per divide multiply speed velocity acceleration viscosity torque density flow rate field exposure newton metre second squared cubed square cubic knot mph stokes poise gal oersted roentgen',
  chip: (p) => fmtCombinedDec(canon((() => { const a = readAmount(p.amount, p.amountNes); return a.ok ? a.dec : D.ZERO; })()), termsOf(p, '', termCount(p.un))),
  inputs: [
    inp('in', 'Quantity', 'any', 'A quantity to take in: text like 9.8m/s² or 5kN·m, or a plain number (an amount in the units chosen here). It’s converted into the units set on this module and replaces Amount while connected.', 'top', true),
  ],
  outputs: [
    out('quantity', 'Quantity', 'text', 'The quantity as text, <amount><units>, for example 9.8m/s². It can feed any Combined Quantity module or the Unit Converter.'),
    out('amount', 'Amount', 'num', 'The amount alone, in the units shown on the module.'),
    out('prefix', 'Prefix', 'text', 'The SI prefix of the amount, as its symbol (k, m, μ …). It is empty when there is no prefix, and it is the prefix that “auto” picked when Prefix is set to auto.'),
    out('unit', 'Unit', 'text', 'The combined unit as written in the quantity: m/s².'),
    out('base', 'SI value', 'num', 'The same quantity in coherent SI units (m/s² for an acceleration, J for a torque, kg/m³ for a density). Handy for comparing or calculating with quantities written in different units.', 'right'),
  ],
  params: combinedParams({}),
  dynamicParams: combinedParams,
  run(c) {
    guard(c, () => {
      const { terms, auto } = readTerms(c, '', termCount(c.params.un));
      const here = formatUnit(terms);
      let base: Dec;
      // The amount as given, when no conversion is needed, so that it never takes a round trip through the SI value.
      let exact: Dec | undefined;
      if (c.has('in')) {
        const v = nesQuantityInput(c.get('in'));
        if (typeof v === 'string') {
          const r = parseCombined(v);
          if (!r.ok) return c.fail(r.error);
          if (r.terms) {
            if (!sameKind(r.terms, terms)) return c.fail(`${formatUnit(r.terms)} doesn’t measure the same thing as ${here}, the combined unit of this module (${siSymbol(dimension(terms))} in SI). Change its units, or send a quantity that fits.`);
            base = combinedToBase(r.dec, r.terms)!;
            if (formatUnit(r.terms) === here) exact = r.dec;
          } else { exact = r.dec; base = combinedToBase(exact, terms)!; }
        } else {
          const x = toDec(v);
          if (!x) return c.fail('The Quantity pin needs text like 9.8m/s² or a number.');
          exact = x; base = combinedToBase(x, terms)!;
        }
      } else { const a = readAmount(c.str('amount'), c.str('amountNes')); if (!a.ok) return c.fail(a.error); exact = a.dec; base = combinedToBase(exact, terms)!; }
      let shown = terms;
      if (auto && terms.length) { shown = [{ ...terms[0], prefix: autoPrefixForDec(base, terms) }, ...terms.slice(1)]; exact = undefined; }
      const amount = canon(exact ?? combinedFromBase(base, shown)!);
      const text = fmtCombinedDec(amount, shown);
      const symbol = formatUnit(shown);
      const si = canon(base);
      const siUnit = siSymbol(dimension(terms));
      c.emit('quantity', text);
        c.emit('nes', quantityNes(text));
      c.emit('amount', packDec(amount));
      c.emit('prefix', shown[0]?.prefix ?? '');
      c.emit('unit', symbol);
      c.emit('base', packDec(si));
      const siFace = faceNumber(si, SUB_FIT, { digits: 6 });
      const sub = symbol === siUnit || (siFace.sci && !shown[0]?.prefix) ? '' : `${siFace.exact ? '=' : '≈'} ${siFace.text} ${siUnit}`;
      c.view({ text: `${faceNumber(amount, MAIN_FIT, { extremeOnly: true }).text}${text.slice(fmtAmountDec(amount).length)}`, symbol, sub, amount: fmtAmountDec(amount) });
    });
  },
  doc: {
    summary: 'Holds a quantity made of several units, such as 9.8 m/s², 5 N·m or 1000 kg/m³, and converts it into any other combination of the same kind.',
    runtime: 'Holds an Amount and a combined unit with as many units as you like. Each unit has an SI prefix, a unit and a power: m with the power 1 and s with the power −2 make m/s², and a negative power divides. Any unit can be combined with any other, with any prefix, in any number. It sends out the quantity as text (<amount><units>), as the amount alone, as the first unit’s SI prefix, as the unit alone and as an SI value. When the Quantity pin carries a signal, the quantity it holds is converted into the units set here, as long as they measure the same thing. Set the first prefix to “auto” and the module picks the step of 1000 that keeps the amount between 1 and 999.',
    errors: [
      'A Quantity input whose units measure something else (a mass sent to a speed) gives an error that names both.',
      'Text that isn’t <amount><units> (for example “m/s5”) gives an error.',
    ],
    examples: [
      'Combined Quantity (m/s) → another Combined Quantity (km/h): convert between units.',
      'Combined Quantity SI value → Compare or Math: calculate with it whatever units it was written in.',
      'Combined Quantity Quantity → Projector: display it as <amount><units>.',
    ],
  },
};

/** Every Quantities module also sends its quantity out as an NES object (mathematical notation), next to the text, amount and SI value. */
const withNes = (d: ModuleDef): ModuleDef => ({ ...d, outputs: [...d.outputs, out('nes', 'Quantity (NES)', 'nes', 'The quantity as an NES object: the amount and its units set as mathematics (9.8 m/s², 5 N·m), with the text form kept beside it. It can feed an Equation, a Projector or another Quantities module.', 'right')] });
export const quantities: ModuleDef[] = [...QUANTITIES.map((q) => (q.id === 'time' ? makeTime(q) : make(q))), combined].map(withNes);
