import type { Ctx, ModuleDef, ParamDef, Params } from '../types';
import { toExactText, toText } from '../util';
import { canon, decFromValue, formatDec, formatOptionsOf, isDec, packDec, parseDec, ratToDec, setScale, toPlain, type Dec } from '../decimal';
import { DecError, ZERO, cmp as decCmp, toDec, toNumber as decNumber } from '../decmath';
import { DEFAULT_SYMBOLS, MAX_BASE, checkSymbols, countDigits, formatBased, parseBased } from '../baseconv';
import { FILE_KIND_BY_ID, isFileDescriptor, type FileKindId } from '../files';
import { SOURCE_KINDS, formatLabel, formatsOf, isKindId, requestConversion, routeLabel, targetsOf } from '../convert';
import { PREFIXES, autoPrefixDec, fmtQuantityDec } from '../quantities';
import { formatDuration, parseDuration } from '../duration';
import { CONV_BY_SYM, CONV_GROUPS, CONV_GROUP_BY_ID, cFromBaseDec, cToBaseDec, ignoresPrefix, parseConv } from '../units';
import { autoPrefixForDec, dimension, fmtCombinedDec, formatUnit, fromBaseDec as combinedFromBase, parseCombined, sameKind, siSymbol, toBaseDec as combinedToBase, type Term } from '../combined';
import { LEGACY_GROUPS, defaultTerm, legacyTerms, readTerms, termCount, termParams, termSettings } from './combinedkit';
import { bol, details, dnum, inp, limit, num, out, sel, txt } from './kit';
import { nesQuantityInput, quantityNes, quantityRow } from '../qtynes';
import { amountParams, readAmount, readNesObject, readSpan, type Amount } from '../qtyamount';
import { nesObject } from '../nesobject';
import { toPlain as rowPlain } from '../../nes/convert';

// The Actors section: modules that carry out one predefined job. Like every module they keep their settings in the inspector and
// show each of them as a setting pin on the node (the registry derives the pins from the parameter list), so a signal can choose
// the formats, units or amounts while the program runs.

const kindName = (id: string) => FILE_KIND_BY_ID.get(id as FileKindId)?.name ?? id;

// ---- File Converter --------------------------------------------------------------------------------------------------------

const FC_OUTS = ['file', 'done', 'content', 'image', 'name', 'ext', 'size'];

/**
 * The settings depend on one another: which categories a file can become depends on its own category, and which formats a result can
 * have depends on the category it becomes. The choices are therefore computed from the settings in hand, and a value that no longer
 * fits falls back to the first choice that does (the registry's resolveParams does this for the inspector and for setting pins alike).
 */
function fileConverterParams(p: Params): ParamDef[] {
  const from: FileKindId = isKindId(p.from) ? p.from : 'image';
  const tos = targetsOf(from);
  const to = (tos as string[]).includes(String(p.to)) ? (p.to as FileKindId) : tos[0];
  const formats = formatsOf(from, to);
  return [
    sel('from', 'Convert from', 'image', SOURCE_KINDS.map((id) => [id, kindName(id)] as [string, string]),
      'The category of the incoming file: Document, Text, PDF, Audio, Video, Image, Spreadsheet, Presentation, Executable, Web, Compressed or Miscellaneous. A file from any other category is refused, with a message that names it.'),
    sel('to', 'Convert to', tos[0], tos.map((id) => [id, kindName(id)] as [string, string]),
      'The category the file becomes. You only see categories this converter can really make from the “from” category, so changing “Convert from” may change this choice too.'),
    sel('format', 'Format', formats[0], formats.map((f) => [f, formatLabel(f)] as [string, string]),
      'The file type of the result, as its extension. The choices depend on “Convert to”.'),
    txt('name', 'Result name', '', 'The name of the new file, without its extension. Leave it empty to keep the name of the incoming file.', { maxLength: 80, placeholder: 'same as the source' }),
    num('quality', 'Picture quality', 0.92, 0.05, 1, 0.01, 'How much detail JPEG and WebP pictures keep, and pictures drawn into a PDF (1 is best, 0.05 is smallest). Every other format ignores it.', undefined, { closed: true }),
    details('the name of the file being converted'),
  ];
}

const fileConverter: ModuleDef = {
  type: 'actor-fileconv', name: 'File Converter', caption: 'File Converter', category: 'Actors', family: 'actor', glyph: 'FCV', size: 'square', delaying: false,
  keywords: 'convert converter file format transform change save as export pdf docx png jpg jpeg webp bmp svg wav zip csv xlsx html txt md rtf image picture document audio spreadsheet',
  inputs: [inp('file', 'File', 'data', 'The file to convert: the File output of a Files node (or of another File Converter). Its category has to match “Convert from”.', 'top')],
  outputs: [
    out('file', 'File', 'data', 'The converted file as a File record. Connect it to a Display to look at it, or to another File Converter to convert it again, or use the inspector to download it.', 'bottom'),
    out('done', 'Done', 'bool', 'True, as an event, each time a new converted file is ready. Cleared while a conversion is running.', 'bottom'),
    out('content', 'Content', 'text', 'The text of the converted file, when it’s a text-like file (text, document, web page, CSV). Empty for pictures, sound, PDF and archives.', 'bottom'),
    out('image', 'Image', 'image', 'The converted picture scaled to at most 256 px, when the result is a picture. Connect it to Image Display.', 'bottom'),
    out('name', 'Name', 'text', 'The name of the converted file, for example report.pdf.', 'right'),
    out('ext', 'Extension', 'text', 'The extension of the converted file in lower case, without the dot.', 'right'),
    out('size', 'Size', 'num', 'The size of the converted file in bytes.', 'right'),
  ],
  params: fileConverterParams({}),
  dynamicParams: fileConverterParams,
  run(c) {
    const v = c.get('file');
    const from = c.str('from') as FileKindId, to = c.str('to') as FileKindId, format = c.str('format');
    const route = routeLabel(from, to, format);
    if (!isFileDescriptor(v)) { c.view({ state: 'error', route }); return c.fail('The File pin needs a file. Connect the File output of a Files node or of another File Converter.'); }
    if (v.type !== from) {
      c.view({ state: 'error', route, name: v.name });
      return c.fail(`“${v.name}” is a ${kindName(v.type)} file, but this converter takes ${kindName(from)} files. Set “Convert from” to ${kindName(v.type)}, or connect a ${kindName(from)} file.`);
    }
    const r = requestConversion({ src: v, to, format, name: c.str('name'), quality: c.num('quality') });
    if (r.status === 'pending') { FC_OUTS.forEach((id) => c.emit(id, undefined)); c.view({ state: 'working', route, name: v.name }); return; }
    if (r.status === 'error') { c.view({ state: 'error', route, name: v.name }); return c.fail(r.message); }
    const { info, desc } = r;
    c.emit('file', desc);
    c.emit('content', info.text);
    c.emit('image', info.image);
    c.emit('name', info.name);
    c.emit('ext', info.ext);
    c.emit('size', info.size);
    if (c.state.last !== desc.id) { c.state.last = desc.id; c.emit('done', true, c.strength, true); }
    if (info.warn) c.warn(info.warn);
    c.view({ state: 'done', route, name: info.name, size: info.size, id: info.id, src: v.name });
  },
  doc: {
    summary: 'Converts a file from one category into another: a picture into a PDF, a document into plain text, a CSV into an Excel workbook, a video into a still frame, or anything into a ZIP.',
    runtime: 'Pick the category the file comes from (Convert from), the category it becomes (Convert to) and the Format. You only see conversions that can really be done in a browser, and the lists of categories and formats follow your choices. The File pin takes the File output of a Files node. While the conversion runs, the node says “Converting…”. When it’s done, the new file comes out on File (to a Display, to another converter, or to the Download button in the inspector), its text on Content, its picture on Image, and Done fires. Everything happens inside this browser, and nothing is uploaded. Every setting is also a pin on the left, so signals can pick the format while the program runs.',
    errors: [
      'A file whose category is different from “Convert from” is refused, with a message that names both.',
      'A file whose content can’t be read (an old .DOC, a damaged archive, a picture or sound this browser can’t decode) gives an error that says why.',
      'Text with characters a PDF’s built-in font can’t show is drawn as pictures of the pages instead, so nothing is lost. The text won’t be selectable, though.',
    ],
    examples: [
      'Image file → File Converter (Image → PDF) → Display: turn a picture into a PDF and view it.',
      'Text file → File Converter (Text → Document, .DOCX) → inspector Download: make a Word document from notes.',
      'Spreadsheet file (.CSV) → File Converter (Spreadsheet → Spreadsheet, .XLSX): make an Excel workbook.',
      'Video file → File Converter (Video → Image, .PNG) → Image Display: grab a still frame.',
    ],
  },
};

// ---- Unit Converter --------------------------------------------------------------------------------------------------------

const SUP: Record<string, string> = { '-': '⁻', '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹' };
const pow10 = (e: number) => `10${String(e).split('').map((ch) => SUP[ch]).join('')}`;
const NONE = 'none';
const AUTO = 'auto';
const prefixSym = (choice: string) => (choice === NONE || choice === AUTO ? '' : choice);
const PREFIX_CHOICES: [string, string][] = PREFIXES.map((p) => [p.sym, `${p.sym} · ${p.name} (${pow10(p.exp)})`] as [string, string]);
const FROM_PREFIXES: [string, string][] = [[NONE, 'none (×1)'], ...PREFIX_CHOICES];
const TO_PREFIXES: [string, string][] = [[NONE, 'none (×1)'], [AUTO, 'auto (best fit)'], ...PREFIX_CHOICES];

const COMBINED = 'combined';
/** Time can also be written the way you say it (2h 40min), as the Time module does: the “h · min · s” choice of the From and To unit. It is not a unit of the table,
 *  it stands for seconds written as hours, minutes and seconds, and only the kind Time offers it. */
const HMS = 'hms';
const HMS_LABEL = 'h · min · s (as you say it)';
const takesHms = (gid: unknown) => gid === 'time';
/** The kinds of quantity the converter offers: each one has units of its own, and “Combined units” takes the rest (speed, acceleration, viscosity …). */
const GROUP_CHOICES: [string, string][] = [...CONV_GROUPS.filter((q) => !LEGACY_GROUPS.has(q.id)).map((q) => [q.id, q.name] as [string, string]), [COMBINED, 'Combined units']];
const GROUP_DOC = 'The kind of quantity to convert: Length, Mass, Time, Temperature, Pressure, Energy, Area, Volume and the rest of the Quantities section, or Combined units for anything made of several units, like km/h, m/s² or N·m. Only units of that kind are offered below, since those are the only ones that can be converted into each other.';

/** The To unit of a combined conversion starts as km/h, so the From unit m/s gives 3.6. */
const toDefault = (i: number) => (i === 1 ? { prefix: 'k', unit: 'm', exp: 1 } : i === 2 ? { unit: 'h', exp: -1 } : defaultTerm(i));
const FROM_UNIT_DOC = 'The unit the amount is written in. The choices are the units of the chosen kind of quantity.';
const FROM_PREFIX_DOC = 'SI prefix of the “From” unit, a power of ten placed in front of it: k + m is the kilometre. Units like ft, lb and psi don’t take prefixes, so it’s ignored for them.';
const TO_UNIT_DOC = 'The unit to convert into. The choices are the units of the chosen kind of quantity.';
const FROM_UNIT_DOC_TIME = 'The unit the amount is written in. The choices are the units of the chosen kind of quantity. “h · min · s” means the way you say it: the amount is then typed as 2 h 40 min and shown as Duration.';
const TO_UNIT_DOC_TIME = 'The unit to convert into. The choices are the units of the chosen kind of quantity. “h · min · s” writes the result the way you say it (2h 40min), ready for a Time module; its Amount is then the total in seconds.';
const FROM_PREFIX_DOC_TIME = 'SI prefix of the “From” unit, a power of ten placed in front of it: m + s is the millisecond. Units like min and h don’t take prefixes, so it’s ignored for them, and for “h · min · s”.';
const TO_PREFIX_DOC_TIME = 'SI prefix of the “To” unit. “auto” picks the step of 1000 that keeps the result between 1 and 999. Ignored for units that don’t take a prefix, and for “h · min · s”.';
const SPAN_DOC = 'How long, typed the way you’d say it: 2 h 40 min, 1h30m, 90 s, 1:30:00, 2.5 hours, 1d 4h. A plain number is seconds. Used when the Quantity pin has no signal and the From unit is “h · min · s”.';
const TO_PREFIX_DOC = 'SI prefix of the “To” unit. “auto” picks the step of 1000 that keeps the result between 1 and 999. Ignored for units that don’t take a prefix.';

/** Hidden parameters and pins used only to keep pre-Combined-Quantity Unit Converter wires working. */
function legacyConverterParams(p: Params): ParamDef[] {
  if (p.legacyCompat !== true) return [];
  const hidden = (key: string, label: string, value: string, doc: string): ParamDef => ({ ...txt(key, label, value, doc, { hidden: true, maxLength: 80 }), pin: false });
  const pin = (key: string, label: string, doc: string): ParamDef => ({ ...txt(key, label, '', doc, { hidden: true, maxLength: 80 }), compatibility: true });
  return [
    { ...bol('legacyCompat', 'Quantity', false, GROUP_DOC), hidden: true, pin: false },
    hidden('legacyGroupDefault', 'Quantity', '', GROUP_DOC),
    hidden('legacyFromDefault', 'From unit', '', FROM_UNIT_DOC),
    hidden('legacyFromPrefixDefault', 'From prefix', NONE, FROM_PREFIX_DOC),
    hidden('legacyToDefault', 'To unit', '', TO_UNIT_DOC),
    hidden('legacyToPrefixDefault', 'To prefix', NONE, TO_PREFIX_DOC),
    pin('legacyGroup', 'Legacy quantity kind', GROUP_DOC),
    pin('legacyFrom', 'Legacy From unit', FROM_UNIT_DOC),
    pin('legacyFromPrefix', 'Legacy From prefix', FROM_PREFIX_DOC),
    pin('legacyTo', 'Legacy To unit', TO_UNIT_DOC),
    pin('legacyToPrefix', 'Legacy To prefix', TO_PREFIX_DOC),
  ];
}

// ---- Digits (Unit Converter, Base Converter) ----------------------------------------------------------------------------------
// “Digits” is a stepper from 0 to ∞ and “All digits” is the ∞ switch right under it. Both are settings, so both have a setting pin: Digits (number) and
// All digits (true / false). On (the default), every digit of the answer is kept, as always; off, the answer is rounded once to Digits places after the point.
const DIGITS_DOC = 'How many digits to keep after the point: 0 gives a whole number, and there is no upper limit but the memory of your browser. The last digit is rounded to the nearest and trailing zeros are dropped. Not used while All digits is on.';
const ALL_DIGITS_DOC = 'The ∞ switch of Digits. On: every digit of the answer is kept (a number that never ends repeats and is written with an ellipsis). Off: the answer is rounded to Digits places.';
const digitParams = (): ParamDef[] => [
  limit(num('digits', 'Digits', 12, 0, Infinity, 1, DIGITS_DOC, 'digits'), 'unlimited'),
  bol('unlimited', 'All digits', true, ALL_DIGITS_DOC),
];
/** The places to keep after the point, or null for every digit. A signal on the Digits pin counts as a number of places, a fraction is cut to a whole number. */
function digitLimit(c: Ctx, key = 'digits'): number | null {
  if (c.bool('unlimited')) return null;
  const n = Math.floor(c.num(key));
  return Number.isFinite(n) ? Math.max(0, n) : null;
}
/** A converted amount rounded to the Digits setting. A number that already ends within the places is left alone, so nothing is ever padded. */
function limitDigits(c: Ctx, d: Dec): Dec {
  const n = digitLimit(c);
  if (n === null || (!d.tail && d.scale <= n)) return d;
  return canon(setScale(d, n, 'nearest'));
}

function unitConverterParams(p: Params): ParamDef[] {
  if (p.group === COMBINED) {
    return [
      sel('group', 'Quantity', 'length', GROUP_CHOICES, GROUP_DOC),
      dnum('amount', 'Amount', 1, -1e15, 1e15, 0.1, 'How much there is to convert, in the “From” units. Used when the Quantity pin has no signal.'),
      { ...num('fn', 'From units', 2, 1, Infinity, 1, 'How many units the “From” unit is made of: any number, 1 or more. Each one has its own prefix, unit and power, so m/s is two units and kg·m/s² is three.'), pin: false, hideRange: true },
      ...termParams('f', termCount(p.fn), 'From unit', defaultTerm, false),
      { ...num('tn', 'To units', 2, 1, Infinity, 1, 'How many units the “To” unit is made of: any number, 1 or more. Each one has its own prefix, unit and power.'), pin: false, hideRange: true },
      ...termParams('t', termCount(p.tn), 'To unit', toDefault, true),
      ...digitParams(),
      ...legacyConverterParams(p),
      details('the quantity that was converted'),
    ];
  }
  const gid = CONV_GROUP_BY_ID.has(String(p.group)) && !LEGACY_GROUPS.has(String(p.group)) ? String(p.group) : 'length';
  const g = CONV_GROUP_BY_ID.get(gid)!;
  const spoken = takesHms(gid);
  const plain = g.units.map((s) => [s, `${s} · ${CONV_BY_SYM.get(s)!.name}`] as [string, string]);
  // Time can be said (2h 40min): the choice comes first, as in the Time module's Show as.
  const choices: [string, string][] = spoken ? [[HMS, HMS_LABEL], ...plain] : plain;
  const fromHms = spoken && p.from === HMS;
  // The amount is a number, except for “h · min · s”, where it is a duration typed as 2 h 40 min (the Time module's Duration). The other one stays as a hidden
  // setting, so the value is still there when a signal on the From unit pin switches between them while the program runs.
  const hide = (q: ParamDef): ParamDef => ({ ...q, hidden: true, pin: false } as ParamDef);
  const amount = dnum('amount', 'Amount', 1, -1e15, 1e15, 0.1, 'How much there is to convert, in the “From” unit. Used when the Quantity pin has no signal.');
  const span = amountParams(SPAN_DOC, '1', 'Duration', 'span').map((q, i) => (i === 0 ? ({ ...q, duration: true } as ParamDef) : q));
  const value: ParamDef[] = !spoken ? [amount] : fromHms ? [...span, hide(amount)] : [amount, ...span.map(hide)];
  return [
    sel('group', 'Quantity', 'length', GROUP_CHOICES, GROUP_DOC),
    ...value,
    sel('from', 'From unit', g.units[0], choices, spoken ? FROM_UNIT_DOC_TIME : FROM_UNIT_DOC),
    sel('fromPrefix', 'From prefix', NONE, FROM_PREFIXES, spoken ? FROM_PREFIX_DOC_TIME : FROM_PREFIX_DOC),
    sel('to', 'To unit', g.units[1] ?? g.units[0], choices, spoken ? TO_UNIT_DOC_TIME : TO_UNIT_DOC),
    sel('toPrefix', 'To prefix', NONE, TO_PREFIXES, spoken ? TO_PREFIX_DOC_TIME : TO_PREFIX_DOC),
    ...digitParams(),
    ...legacyConverterParams(p),
    details('the quantity that was converted'),
  ];
}

/** Older programs converted Speed, Acceleration, Viscosity … as kinds of their own: those units are now terms of a combined unit. */
function upgradeConverter(raw: Params): Params {
  const group = String(raw.group);
  if (!LEGACY_GROUPS.has(group) && raw.legacyCompat !== true) return raw;
  const legacyGroup = String(raw.legacyGroupDefault ?? group);
  const seeded: Params = {
    ...raw,
    legacyCompat: true,
    legacyGroupDefault: legacyGroup,
    legacyFromDefault: String(raw.legacyFromDefault ?? raw.from ?? ''),
    legacyFromPrefixDefault: String(raw.legacyFromPrefixDefault ?? raw.fromPrefix ?? NONE),
    legacyToDefault: String(raw.legacyToDefault ?? raw.to ?? ''),
    legacyToPrefixDefault: String(raw.legacyToPrefixDefault ?? raw.toPrefix ?? NONE),
  };
  if (!LEGACY_GROUPS.has(group)) return seeded;
  const first = CONV_GROUP_BY_ID.get(group)!.units;
  const from = legacyTerms(seeded.legacyFromPrefixDefault, seeded.legacyFromDefault || first[0]);
  const to = legacyTerms(seeded.legacyToPrefixDefault, seeded.legacyToDefault || first[1] || first[0]);
  if (!from || !to) return { ...seeded, group: 'length' };
  return { ...seeded, group: COMBINED, fn: from.length, tn: to.length, ...termSettings('f', from), ...termSettings('t', to, seeded.legacyToPrefixDefault === AUTO) };
}

/** A saved legacy unit setting, constrained to the choices that were valid for the selected group. */
function legacyConverterSetting(c: Ctx, key: 'From' | 'To', group: string, fallback: string): { unit: string; prefix: string } {
  const choices = CONV_GROUP_BY_ID.get(group)?.units ?? [];
  const unitKey = key === 'From' ? 'legacyFrom' : 'legacyTo';
  const prefixKey = key === 'From' ? 'legacyFromPrefix' : 'legacyToPrefix';
  const unitDefault = c.str(key === 'From' ? 'legacyFromDefault' : 'legacyToDefault');
  const prefixDefault = c.str(key === 'From' ? 'legacyFromPrefixDefault' : 'legacyToPrefixDefault');
  const requested = c.str(unitKey) || unitDefault;
  const unit = choices.includes(requested) ? requested : fallback;
  const requestedPrefix = c.str(prefixKey) || prefixDefault || NONE;
  const prefixChoices = key === 'From' ? FROM_PREFIXES : TO_PREFIXES;
  const prefix = prefixChoices.some(([value]) => value === requestedPrefix) ? requestedPrefix : NONE;
  return { unit, prefix };
}

function legacyCombinedSettings(c: Ctx, group: string): { from: Term[]; to: Term[]; auto: boolean; label: string } | undefined {
  const choices = CONV_GROUP_BY_ID.get(group);
  if (!choices) return undefined;
  const seededGroup = c.str('legacyGroupDefault');
  const savedFrom = c.str('legacyFromDefault');
  const savedTo = c.str('legacyToDefault');
  const fromFallback = seededGroup === group && choices.units.includes(savedFrom) ? savedFrom : choices.units[0];
  const toFallback = seededGroup === group && choices.units.includes(savedTo) ? savedTo : choices.units[1] ?? choices.units[0];
  const f = legacyConverterSetting(c, 'From', group, fromFallback);
  const t = legacyConverterSetting(c, 'To', group, toFallback);
  const from = legacyTerms(f.prefix, f.unit), auto = t.prefix === AUTO;
  const to = legacyTerms(auto ? NONE : t.prefix, t.unit);
  return from && to ? { from, to, auto, label: choices.name } : undefined;
}

/** The Unit Converter for Combined units: any combined unit into any other combined unit that measures the same thing. */
function runCombined(c: Ctx, settings?: { from: Term[]; to: Term[]; auto: boolean; label?: string }) {
  try { runCombinedExact(c, settings); } catch (e) {
    if (e instanceof DecError || e instanceof RangeError) return c.fail('That quantity is too large to hold.');
    throw e;
  }
}

// Conversions are exact (see core/exactqty.ts): every digit of the amount is kept, and so is every digit of the answer.
function runCombinedExact(c: Ctx, settings?: { from: Term[]; to: Term[]; auto: boolean; label?: string }) {
  let from = settings?.from ?? readTerms(c, 'f', termCount(c.params.fn)).terms;
  const configuredTo = readTerms(c, 't', termCount(c.params.tn));
  let to = settings?.to ?? configuredTo.terms;
  const auto = settings?.auto ?? configuredTo.auto;
  let detectedFrom = false;
  let amount: Dec;
  if (c.has('in')) {
    const v = nesQuantityInput(c.get('in'));
    if (typeof v === 'string') {
      const r = parseCombined(v);
      if (!r.ok) return c.fail(r.error);
      if (r.terms) { from = r.terms; detectedFrom = true; }
      amount = r.dec;
    } else {
      const x = toDec(v);
      if (!x) return c.fail('The Quantity pin needs text like 120km/h or a number.');
      amount = x;
    }
  } else amount = c.dec('amount');
  // A quantity that says what it is (km/h, m/s², N·m, min) is converted into the coherent SI unit of its kind when the To unit measures something else.
  if (detectedFrom && !sameKind(from, to)) { const si = parseCombined(`1${siSymbol(dimension(from))}`); if (si.ok && si.terms && sameKind(from, si.terms)) to = si.terms; }
  if (!sameKind(from, to)) return c.fail(`${formatUnit(from)} (${siSymbol(dimension(from))} in SI) and ${formatUnit(to)} (${siSymbol(dimension(to))} in SI) don’t measure the same thing, so one can’t be converted into the other. Change the units so that both measure the same.`);
  const base = combinedToBase(amount, from)!;
  const shown = auto && to.length ? [{ ...to[0], prefix: autoPrefixForDec(base, to) }, ...to.slice(1)] : to;
  const result = limitDigits(c, canon(combinedFromBase(base, shown)!));
  const text = fmtCombinedDec(result, shown);
  c.emit('quantity', text);
  c.emit('nes', quantityNes(text));
  c.emit('amount', packDec(result));
  c.emit('unit', formatUnit(shown));
  c.emit('base', packDec(canon(base)));
  c.view({ text, src: fmtCombinedDec(canon(amount), from), from: formatUnit(from), to: formatUnit(shown), group: settings?.label ?? 'Combined units' });
}

function legacyStandardSettings(c: Ctx, group: string): { from: string; fromPrefix: string; to: string; toPrefix: string } | undefined {
  const choices = CONV_GROUP_BY_ID.get(group);
  if (!choices) return undefined;
  const from = legacyConverterSetting(c, 'From', group, choices.units[0]);
  const to = legacyConverterSetting(c, 'To', group, choices.units[1] ?? choices.units[0]);
  return { from: from.unit, fromPrefix: from.prefix, to: to.unit, toPrefix: to.prefix };
}

/** Run the pre-Combined-Quantity converter for an ordinary kind, including settings migrated from old pins. */
function runStandard(c: Ctx, gid: string, override?: { from: string; fromPrefix: string; to: string; toPrefix: string }) {
  try { runStandardExact(c, gid, override); } catch (e) {
    if (e instanceof DecError || e instanceof RangeError) return c.fail('That quantity is too large to hold.');
    throw e;
  }
}

type Detected = { group: string; unit: string; prefix: string };
/** What a quantity says about itself: its kind (Time), its unit (min) and its prefix, read from the quantity alone. A spelling that fits two units (min is the minute, and
 *  also milli-inch) is read as the unit that needs no prefix, whatever kind the converter happens to be set to. */
function detectQuantity(v: unknown): Detected | undefined {
  const x = nesQuantityInput(v);
  const text = typeof x === 'string' ? x.trim() : '';
  if (!text) return undefined;
  const r = parseConv(/^[+-]?[\d.]/.test(text) ? text : `1${text}`, '');
  if (r.ok) return r.q ? { group: r.q.group, unit: r.q.unit, prefix: r.q.prefix } : undefined;
  // A span of time written the way you say it (2 h 40 min, 1h30m, 1:30:00) is Time, read in seconds: the To unit then
  // falls to the first unit that is not the claimed one, seconds, so a duration comes out as 9600s. On a From or To unit pin it chooses “h · min · s”: the
  // converter then reads, or writes, the time the way you say it.
  if (parseDuration(text).ok) return { group: 'time', unit: HMS, prefix: '' };
  return undefined;
}

/** The kind, unit and prefix chosen by a quantity that arrives on a setting pin of the converter: Quantity (kind), From unit or To unit. */
function detectOnPins(c: Ctx): { group?: string; from?: Detected; to?: Detected } {
  const out: { group?: string; from?: Detected; to?: Detected } = {};
  const kindId = (t: unknown) => typeof t === 'string' && (CONV_GROUP_BY_ID.has(t) || t === COMBINED);
  const g = c.get('p:group');
  if (g !== undefined && !kindId(nesQuantityInput(g))) out.group = detectQuantity(g)?.group;
  const f = c.get('p:from');
  if (f !== undefined) { const d = detectQuantity(f); if (d) { out.from = d; out.group ??= d.group; } }
  const t = c.get('p:to');
  if (t !== undefined) { const d = detectQuantity(t); if (d) { out.to = d; out.group ??= d.group; } }
  return out;
}

function runStandardExact(c: Ctx, gid0: string, override?: { from: string; fromPrefix: string; to: string; toPrefix: string }) {
  let gid = gid0;
  let g = CONV_GROUP_BY_ID.get(gid)!;
  // A unit of the kind, or (Time only) “h · min · s”: time as you say it.
  const has = (u: string) => g.units.includes(u) || (takesHms(g.id) && u === HMS);
  let from = override?.from ?? c.str('from');
  let fp = prefixSym(override?.fromPrefix ?? c.str('fromPrefix'));
  let to = override?.to ?? c.str('to');
  const choice0 = override?.toPrefix ?? c.str('toPrefix');
  let toPrefixPinned: string | undefined;
  // Auto-detect, by default: whatever arrives (a quantity on the Quantity pin, or on the Quantity, From unit and To unit setting pins) says which kind and unit it is.
  const pins = override ? {} : detectOnPins(c);
  let detected: Detected | undefined = c.has('in') ? detectQuantity(c.get('in')) : undefined;
  detected ??= pins.from;
  const wanted = detected?.group ?? pins.group ?? pins.to?.group;
  if (wanted && wanted !== gid) {
    if (LEGACY_GROUPS.has(wanted) || !CONV_GROUP_BY_ID.has(wanted)) return runCombined(c);
    gid = wanted; g = CONV_GROUP_BY_ID.get(gid)!;
    if (!has(from)) { from = g.units[0]; fp = ''; }
    if (!has(to)) to = g.units.find((u) => u !== (detected?.unit ?? from)) ?? g.units[0];
  }
  if (pins.from && pins.from.unit && has(pins.from.unit)) { from = pins.from.unit; fp = pins.from.prefix; }
  if (pins.to && has(pins.to.unit)) { to = pins.to.unit; toPrefixPinned = pins.to.prefix || NONE; }
  if (!has(from)) from = g.units[0];
  // Time said as hours, minutes and seconds, in or out: seconds underneath, as in the Time module.
  let saidIn = takesHms(g.id) && from === HMS;
  const saidOut = takesHms(g.id) && to === HMS;
  let amount: Dec;
  let parsedBase: Dec | undefined;
  if (c.has('in')) {
    const v = nesQuantityInput(c.get('in'));
    if (typeof v === 'string') {
      const r = parseConv(v, '');
      if (r.ok) {
        if (r.q) { from = r.q.unit; fp = r.q.prefix; amount = r.q.dec; parsedBase = r.q.baseDec; saidIn = false; } else amount = r.dec;
      } else {
        // Not one amount and one unit: a span of time (2h 40min) is read as seconds, the base of Time.
        const dur = parseDuration(v);
        const sec = dur.ok ? parseDec(String(dur.seconds)) : undefined;
        if (!sec?.ok) return c.fail(r.error);
        from = 's'; fp = ''; saidIn = true;
        amount = sec.dec; parsedBase = sec.dec;
      }
    } else {
      const x = toDec(v);
      if (!x) return c.fail('The Quantity pin needs text like 5280ft or a number.');
      amount = x;
    }
  } else if (saidIn) {
    // The Duration setting (typed as 2 h 40 min). When a signal on the From unit pin turned a numeric converter into “h · min · s”, the Amount setting is still the one in use, in seconds.
    const useAmount = !c.has('p:span') && (c.has('p:amount') || c.has('p:from'));
    if (useAmount) amount = c.dec('amount');
    else { const a = readSpan(c.str('span'), c.str('spanNes')); if (!a.ok) return c.fail(a.error); amount = a.dec; }
  } else amount = c.dec('amount');
  // “h · min · s” stands for seconds: no unit table entry and no prefix.
  const fromUnit = from === HMS ? 's' : from;
  if (from === HMS) fp = '';
  // A prefix explicitly typed with a non-prefixable unit (for example 1kft) is valid input; only the From prefix setting is ignored.
  if (parsedBase === undefined && ignoresPrefix(fromUnit)) fp = '';
  const base = parsedBase ?? cToBaseDec(amount, fp, fromUnit)!;
  if ((saidIn || saidOut) && decCmp(base, ZERO) < 0) return c.fail('A time can’t be negative.');
  const choice = toPrefixPinned ?? choice0;
  let tp = prefixSym(choice);
  if (!has(to)) return c.fail(`“${to}” isn’t a unit of ${g.name.toLowerCase()}.`);
  const srcText = saidIn ? formatDuration(decNumber(base), { compact: true, plain: true }) : fmtQuantityDec(canon(amount), fp, fromUnit);
  if (saidOut) {
    // Written the way you say it, exactly as the Time module writes it: 2h 40min. Amount is the total in seconds.
    const text = formatDuration(decNumber(base), { compact: true, plain: true });
    c.emit('quantity', text);
    c.emit('nes', quantityNes(text));
    c.emit('amount', packDec(canon(base)));
    c.emit('unit', 's');
    c.emit('base', packDec(canon(base)));
    c.view({ text, src: srcText, from: saidIn ? HMS_LABEL : fp + fromUnit, to: HMS_LABEL, group: g.name, said: true, saidSrc: saidIn });
    return;
  }
  if (ignoresPrefix(to)) tp = '';
  else if (choice === AUTO) tp = autoPrefixDec(cFromBaseDec(base, '', to)!);
  const result = limitDigits(c, canon(cFromBaseDec(base, tp, to)!));
  const text = fmtQuantityDec(result, tp, to);
  c.emit('quantity', text);
  c.emit('nes', quantityNes(text));
  c.emit('amount', packDec(result));
  c.emit('unit', tp + to);
  c.emit('base', packDec(canon(base)));
  c.view({ text, src: srcText, from: saidIn ? HMS_LABEL : fp + fromUnit, to: tp + to, group: g.name, saidSrc: saidIn });
}

const unitConverter: ModuleDef = {
  type: 'actor-unitconv', operands: ['in'], name: 'Unit Converter', caption: 'Unit Converter', category: 'Actors', family: 'actor', glyph: 'UNIT', size: 'square', source: true,
  keywords: 'convert converter unit units measurement quantity metric imperial length mass temperature celsius fahrenheit kelvin feet inches miles kilometres pounds kilograms gallons litres speed mph pressure psi energy area combined compound per acceleration viscosity torque density',
  inputs: [inp('in', 'Quantity', 'any', 'A quantity to convert: text with a unit, like 5280ft, or a plain number (an amount in the “From” unit). It replaces Amount while it’s connected, and a unit written in the text replaces the “From” unit and prefix.', 'top', true)],
  outputs: [
    out('quantity', 'Quantity', 'text', 'The converted quantity as text, <amount><unit>, for example 1.609km. It can feed any Quantities module.', 'bottom'),
    out('amount', 'Amount', 'num', 'The converted amount alone, in the “To” prefix and unit.', 'bottom'),
    out('unit', 'Unit', 'text', 'The “To” unit with its prefix, for example km.', 'bottom'),
    out('base', 'SI value', 'num', 'The same quantity in the coherent SI unit for its kind (metre, kilogram, second, kelvin …). Handy for comparing or calculating with quantities that were written in different units.', 'right'),
  ],
  params: unitConverterParams({}),
  dynamicParams: unitConverterParams,
  migrate: upgradeConverter,
  run(c) {
    const gid = c.str('group');
    const legacyGroup = c.str('legacyGroup');
    const legacySignal = !!(legacyGroup || c.str('legacyFrom') || c.str('legacyFromPrefix') || c.str('legacyTo') || c.str('legacyToPrefix'));
    const effectiveGroup = legacySignal && CONV_GROUP_BY_ID.has(legacyGroup) ? legacyGroup : gid;
    if (legacySignal && LEGACY_GROUPS.has(effectiveGroup)) {
      const settings = legacyCombinedSettings(c, effectiveGroup);
      if (!settings) return c.fail('The old unit settings can’t be read.');
      return runCombined(c, settings);
    }
    if (legacySignal && CONV_GROUP_BY_ID.has(effectiveGroup)) {
      const settings = legacyStandardSettings(c, effectiveGroup);
      if (!settings) return c.fail('The old unit settings can’t be read.');
      return runStandard(c, effectiveGroup, settings);
    }
    if (legacySignal && gid === COMBINED) {
      const group = CONV_GROUP_BY_ID.has(legacyGroup) ? legacyGroup : c.str('legacyGroupDefault');
      const settings = legacyCombinedSettings(c, group);
      if (!settings) return c.fail('The old unit settings can’t be read.');
      return runCombined(c, settings);
    }
    if (gid === COMBINED) return runCombined(c);
    return runStandard(c, gid);
  },
  doc: {
    summary: 'Converts a quantity into another unit of the same kind: kilometres into miles, °C into °F, pounds into kilograms, litres into gallons.',
    runtime: 'Choose the kind of quantity (Length, Mass, Temperature, Combined units …), the Amount, the unit it’s written in (From, with an optional SI prefix) and the unit to convert into (To, with a prefix or “auto”). You only see units of the chosen kind, so a length can never be turned into a mass. The result comes out as text (<amount><unit>), as an amount, as the unit, and as an SI value. The Quantity pin takes text like 5280ft or 26.2mi (the unit written there replaces the From unit) or a plain number (an amount in the From unit), and replaces Amount while it’s connected. Choose Combined units for anything made of several units, like km/h, m/s² or N·m: the From and the To unit then have as many units as you need, each with a prefix, a unit and a power, and the Quantity pin takes text like 120km/h. Digits is a stepper from 0 to ∞ and All digits is its ∞ switch: on (the default) every digit of the answer is kept, off rounds the converted amount once to Digits places after the point. Every setting is also a pin on the left, so signals can switch units while the program runs. It knows every unit in the Quantities section plus common everyday ones: inches, feet, yards, miles, pounds, ounces, °F, gallons, mph, psi, acres, bytes and more.',
    errors: [
      'A Quantity input in a unit of another kind (5kg sent to a length converter) gives an error that names both kinds.',
      'Text that isn’t <amount><unit> (like “ft5”) gives an error.',
    ],
    examples: [
      'Constant (text “26.2mi”) → Unit Converter (Length, To km) → Display: show a marathon in kilometres.',
      'Length module Quantity → Unit Converter → Display: convert a Quantities module’s value.',
      'Constant (a number) → Unit Converter Amount pin: convert a live value.',
    ],
  },
};

// ---- Number Formatter ------------------------------------------------------------------------------------------------------

const NF_MODES: [string, string][] = [
  ['places', 'Round to n decimal places'], ['digits', 'Round to n significant digits'], ['sci', 'Scientific notation'], ['eng', 'Engineering notation'], ['plain', 'Exact (no rounding)'],
];
const NF_ROUNDING: [string, string][] = [
  ['nearest', 'Nearest (halves away from zero)'], ['even', 'Nearest (halves to even)'], ['up', 'Up (toward +∞)'], ['down', 'Down (toward −∞)'], ['zero', 'Toward zero (cut off)'], ['away', 'Away from zero'],
];

const numberFormatter: ModuleDef = {
  type: 'actor-numfmt', operands: ['in'], name: 'Number Formatter', caption: 'Number Formatter', category: 'Actors', family: 'actor', glyph: 'FMT', size: 'square', source: true,
  keywords: 'number format formatter round rounding decimal places digits significant figures scientific engineering notation exponent mantissa precision truncate ceiling floor banker',
  inputs: [inp('in', 'Number', 'any', 'The number to format: text, a number, or an NES object (an Equation’s y(x) (NES), a Quantity, a calculation like 1/3). Text keeps every digit it has (for example the Text output of a Decimal), so the rounding is done once, on the full value. A plain number is read by its shortest exact text. It replaces Value while it’s connected.', 'top', true)],
  outputs: [
    out('text', 'Formatted', 'text', 'The number written as text in the chosen format, like 3.14, 1.235e+3 or 12.35e+3. Every digit you asked for is there, trailing zeros included.', 'bottom'),
    out('number', 'Number', 'num', 'The rounded value as a number, with every digit of it. The arithmetic nodes carry on from exactly this value.', 'bottom'),
    out('mantissa', 'Mantissa', 'num', 'The digits before the power of ten in scientific form (1.235), or in engineering form (12.35) when that’s the notation you picked. The plain modes use the scientific form.', 'right'),
    out('exponent', 'Exponent', 'num', 'The power of ten that goes with Mantissa. In engineering notation it’s always a multiple of three.', 'right'),
  ],
  params: [
    ...amountParams('The number to format, with as many digits as you like. Used when the Number pin has no signal.', '1234.56789', 'Value', 'value', { maxLength: 5000, placeholder: 'Any number, any number of digits' }),
    sel('mode', 'Format', 'places', NF_MODES, 'What to do with the number. Round to n decimal places and Round to n significant digits shorten it. Scientific and Engineering notation write it with a power of ten. Exact only rewrites it and drops nothing.'),
    num('n', 'Digits (n)', 2, 0, Infinity, 1, 'How many decimal places (Round to n decimal places) or significant digits (the other formats) to keep. For decimal places, 0 gives a whole number. For significant digits and the two notations, 0 means keep every digit.'),
    sel('rounding', 'Rounding', 'nearest', NF_ROUNDING, 'How to round a number that doesn’t fit. It decides what 2.5 and −2.5 become at 0 places, and whether a leftover digit pushes the last kept digit up.'),
    bol('trim', 'Trim trailing zeros', false, 'Off: 3.1 at 3 places comes out as 3.100. On: it stays 3.1. This applies to every format, including the mantissa in scientific and engineering notation.'),
    sel('style', 'Exponent style', 'e', [['e', 'e-notation (1.5e+3)'], ['x10', 'Times ten (1.5 × 10³)']], 'How the power of ten is written in scientific and engineering notation. The other formats ignore it.'),
    details('how the number is being formatted'),
  ],
  run(c) {
    const viaPin = c.has('in');
    const src = viaPin ? c.get('in') : c.str('value');
    // A number keeps every digit it is written with. An NES object (an Equation's value, a Quantity) or an expression (1/3, √2, 25!) is worked out exactly first.
    let r: { ok: true; dec: Dec } | { ok: false; error: string };
    if (viaPin) {
      const direct = decFromValue(src);
      const nes: Amount | null = direct.ok ? null : readNesObject(src) ?? (typeof src === 'string' ? readAmount(src) : null);
      r = direct.ok ? direct : nes?.ok ? nes : { ok: false, error: `“${toText(src).slice(0, 40)}” isn’t a number, so it can’t be formatted.` };
    } else r = readAmount(c.str('value'), c.str('valueNes'));
    if (!r.ok) {
      c.view({ state: 'error' });
      return c.fail(r.error);
    }
    const opts = formatOptionsOf(c.params);
    const f = formatDec(r.dec, opts);
    c.emit('text', f.text);
    c.emit('number', packDec(f.rounded));
    const m = parseDec(f.mantissa);
    c.emit('mantissa', m.ok ? packDec(m.dec) : undefined);
    c.emit('exponent', f.exponent);
    // The same number as NES mathematics: a power of ten is a real superscript (1.235 × 10³), whatever the text style says.
    const row = quantityRow(formatDec(r.dec, { ...opts, style: 'x10' }).text);
    c.emit('nes', nesObject([row], [rowPlain(row.filter((n) => n.v !== '…'))]));
    c.view({ text: f.text, mode: c.str('mode'), n: c.num('n') });
  },
  doc: {
    summary: 'Rounds a number to n decimal places or n significant digits, or writes it in scientific or engineering notation. This is the only place where numbers get rounded.',
    runtime: 'Takes the number on the Number pin (or the Value setting, which is an NES equation: 1234.5, 1/3, √2 or 25! are all worked out exactly), keeps every digit it has, and applies the chosen Format once. The result comes out as text on Formatted, as a number on Number, as Mantissa and Exponent, and as an NES object on Formatted (NES), where a power of ten is a real superscript. Decimals never round by themselves, so wire a Decimal’s Text output here to round it exactly, however many digits it has. Every setting is also a pin on the left, so signals can change the number of digits while the program runs.',
    errors: [
      'An input that isn’t a number (for example “1,5” with a comma, or “abc”) gives an error.',
    ],
    examples: [
      'Decimal (3.14159265358979323846) Text → Number Formatter (10 decimal places) → Display: 3.1415926536.',
      'Constant → Number Formatter (Scientific, 3 digits) → Display: 123456 reads 1.23e+5.',
      'Decimal Text → Number Formatter (Engineering) → Exponent output: pick the power of three for a unit prefix.',
    ],
  },
};

/** The Number Formatter also sends the formatted number out as an NES object, set as mathematics. */
const numberFormatterNes: ModuleDef = { ...numberFormatter, outputs: [...numberFormatter.outputs, out('nes', 'Formatted (NES)', 'nes', 'The formatted number as an NES object: set as mathematics, with scientific and engineering notation written as a real power of ten (1.235 × 10³). It can feed an Equation, a Quantities module, a Display or another Number Formatter.', 'bottom')] };

// ---- Base Converter --------------------------------------------------------------------------------------------------------

/** What arrives on the Number pin, as digits to read in the From base. A number is read by the digits it is written with. */
function digitsOf(v: unknown): string | undefined {
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || isDec(v)) {
    const t = toExactText(v);
    if (/e/i.test(t)) { const r = parseDec(t); return r.ok ? toPlain(r.dec) : t; }
    return t;
  }
  return undefined;
}

/** Digits of the Base Converter: the places kept after the point in the To base. All digits (on by default) writes every digit, a repeating fraction ending in an ellipsis. */
const baseDigitParams = (): ParamDef[] => [
  limit(num('precision', 'Digits', 12, 0, Infinity, 1, 'How many digits to keep after the point in the To base: 0 gives a whole number, and there is no upper limit but the memory of your browser. The last digit is rounded to the nearest and trailing zeros are dropped. Not used while All digits is on.', 'digits'), 'unlimited'),
  bol('unlimited', 'All digits', true, 'The ∞ switch of Digits. On: every digit is written out, and a fraction that never ends repeats, so its repeating digits are followed by an ellipsis (0.1 in base 2 is 0.00011001100110011...). Off: the fraction is rounded to Digits places.'),
];
/** Programs saved with “Round the fraction” keep working: it was the opposite of All digits. */
function upgradeBase(raw: Params): Params {
  if (!('round' in raw)) return raw;
  const { round, ...rest } = raw;
  return 'unlimited' in rest ? rest : { ...rest, unlimited: !round };
}

const baseConverter: ModuleDef = {
  migrate: upgradeBase,
  type: 'actor-baseconv', operands: ['in'], name: 'Base Converter', caption: 'Base Converter', category: 'Actors', family: 'actor', glyph: 'BASE', size: 'square', source: true,
  keywords: 'base converter radix binary octal decimal hexadecimal hex number system numeral positional unary tally base36 base40 convert digits symbols',
  inputs: [inp('in', 'Number', 'any', 'The number to convert, written in the From base. A number is read by the digits it’s written with (101 is the digits 1, 0, 1). Text keeps every digit. Replaces Value while it’s connected.', 'top', true)],
  outputs: [
    out('text', 'Converted', 'text', 'The number written in the To base, with the chosen Symbols, for example FF, 11111111 or -2A.8.', 'bottom'),
    out('number', 'Decimal value', 'num', 'The same number as a plain decimal, exactly, with every digit it needs. A fraction that never ends repeats, and is kept as the repeating number it is (0.33333...).', 'bottom'),
    out('digits', 'Digits', 'num', 'How many digits the converted number has. The sign and the point aren’t counted.', 'right'),
  ],
  params: [
    txt('value', 'Value', '255', 'The number to convert, written in the From base. It can have a sign, a point and any number of digits (FF.8, -101.01). Used when the Number pin has no signal.', { maxLength: 5000, placeholder: 'Digits written in the From base' }),
    num('from', 'From base', 10, 1, MAX_BASE, 1, 'The base the Value is written in, from 1 to 40. Base 1 is tally marks (111 is three), 2 is binary, 8 is octal, 10 is decimal and 16 is hexadecimal.', undefined, { closed: true }),
    num('to', 'To base', 16, 1, MAX_BASE, 1, 'The base to write the number in, from 1 to 40. Base 1 is tally marks, written with the second symbol, and zero with the first.', undefined, { closed: true }),
    ...baseDigitParams(),
    txt('symbols', 'Symbols', DEFAULT_SYMBOLS, 'The characters used as digits, in order: the first is zero, the next is one, and so on. The default is 0-9, A-Z and then a, b, c, d, which covers every base up to 40. Edit it to use your own symbols. You need at least as many different characters as the larger base, and they all have to be different. The characters - + . _ and spaces can’t be used.', { maxLength: 64, placeholder: DEFAULT_SYMBOLS }),
    details('the bases being converted'),
  ],
  run(c) {
    const from = Math.round(c.num('from')), to = Math.round(c.num('to'));
    const symbols = c.str('symbols');
    const bad = checkSymbols(symbols, Math.max(from, to, 2));
    if (bad) { c.view({ state: 'error' }); return c.fail(bad); }
    const viaPin = c.has('in');
    const src = viaPin ? digitsOf(c.get('in')) : c.str('value');
    if (src === undefined) { c.view({ state: 'error' }); return c.fail('This isn’t a number, so it can’t be converted.'); }
    const read = parseBased(src, from, symbols);
    if (!read.ok) { c.view({ state: 'error' }); return c.fail(read.error); }
    const places = digitLimit(c, 'precision');
    const written = formatBased(read.value, to, symbols, places);
    if (!written.ok) { c.view({ state: 'error' }); return c.fail(written.error); }
    if (to === 1 && written.value.rounded) c.warn('Base 1 writes whole numbers only: the fraction was rounded.');
    c.emit('text', written.value.text);
    c.emit('number', packDec(ratToDec(read.value.neg ? -read.value.n : read.value.n, read.value.d)));
    c.emit('digits', countDigits(written.value.text));
    c.view({ text: written.value.text, from, to });
  },
  doc: {
    summary: 'Writes a number in a different base, from base 1 (tally marks) to base 40, using symbols you can choose.',
    runtime: 'Reads the number on the Number pin (or the Value setting) as digits in the From base, and writes it out in the To base. Numbers of any size are converted exactly, before and after the point. If a fraction never ends in the To base, it repeats (0.1 in binary is 0.0001100110011...). It’s written with its repeating digits followed by an ellipsis, and you can read text written that way back in the From base. Digits is a stepper from 0 to ∞: turn All digits off to round the fraction to that many places after the point instead (0 gives a whole number, and the only limit is the memory of your browser). The default symbols are 0-9, A-Z and a-d (40 in all). Bases up to 16 read as usual (FF), and bases up to 36 accept letters in either case. Edit Symbols to use other characters. Base 1 is tally marks: a number is that many marks (the second symbol), and zero is the first symbol. Every setting is also a pin on the left, so signals can pick the bases while the program runs.',
    errors: [
      'A digit that doesn’t exist in the From base (like 2 in binary, or a letter beyond the base) gives an error that lists the digits.',
      'Symbols with too few characters for the larger base, a repeated symbol, or a - + . _ or space among the digits give an error.',
      'A fraction in base 1 isn’t possible on input, and it’s rounded on output (with a warning).',
    ],
    examples: [
      'Constant 255 → Base Converter (From 10, To 16) → Display: FF.',
      'Base Converter (From 2, To 10) with Value 101101: 45.',
      'Base Converter (To 40) → Display: a long number in a few characters.',
      'Switch → Base Converter To base pin: flip between binary and hexadecimal while the program runs.',
    ],
  },
};

/** The Unit Converter also sends the converted quantity out as an NES object (mathematical notation); the Base Converter is left as it was. */
const unitConverterNes: ModuleDef = { ...unitConverter, outputs: [...unitConverter.outputs, out('nes', 'Quantity (NES)', 'nes', 'The converted quantity as an NES object: the amount and its unit set as mathematics, with the text form kept beside it. It can feed an Equation, a Display or a Quantities module.', 'right')] };
export const actors: ModuleDef[] = [fileConverter, unitConverterNes, numberFormatterNes, baseConverter];
