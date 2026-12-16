import type { CompoundDef, ModuleDef, ParamDef, Params, PortDef, PortType, NodeInst, Side } from './types';
import { GRID, SIZES } from './types';
import { sensors } from './modules/sensors';
import { nuclei } from './modules/nuclei';
import { nodes } from './modules/nodes';
import { strmods } from './modules/strmods';
import { baseData } from './modules/basedata';
import { behaviors, places } from './modules/behavior';
import { graph2d, graph3d } from './modules/graphs';
import { timekeeping } from './modules/timekeeping';
import { quantities } from './modules/quantities';
import { files } from './modules/files';
import { actors } from './modules/actors';
import { engines } from './modules/engines';
import { algebraEngine } from './modules/algebra';
import { logic } from './modules/logic';
import { gates } from './modules/gates';
import { workspace } from './modules/workspace';
import { thirdParty } from './modules/thirdparty';
import { getLang, tr } from '../i18n';
import { localizeDef } from './localize';
import { withLegacyKeywords } from './lexicon';
import { txt } from './modules/kit';
import { clamp, fmtBound, numText } from './util';
import { fromNumber, isDec, packDec, toNumber, toPlain, type Dec } from './decimal';
import { cmp, toDec } from './decmath';
import { formatBase, parseDuration, toBaseUnit } from './duration';
import { parseQuantity } from './quantities';
import { isEquation } from './equation';
import { isObjectRow } from './nesobject';
import { encodeRows } from '../nes/store';
import { cleanRefs, keepOf, mentionsVar, REF_KEY, refsOf, takesVars } from './globals';

const info: ModuleDef[] = [
  {
    type: 'comment', name: 'Comment', caption: 'Comment', category: 'Info', family: 'info', glyph: '//', size: 'small', keywords: 'note annotation text label',
    title: () => '//', inputs: [], outputs: [], params: [txt('text', 'Note', 'Note to self', 'Free text shown on the workspace. It doesn’t change how the program runs.', { multiline: true, maxLength: 500 })],
    run() {},
    doc: { summary: 'A note for yourself. It never affects how the program runs.', runtime: 'None. Long notes wrap and get clipped inside the node. The full text is in the inspector.' },
  },
  {
    type: 'by', name: 'By', caption: 'Credit', category: 'Info', family: 'info', glyph: 'BY', size: 'chip', keywords: 'author signature credit owner',
    chip: (p) => String(p.author || '—'), inputs: [], outputs: [], params: [txt('author', 'Author', 'anonymous', 'Credit shown on the program. It’s just a label, not a verified identity.', { maxLength: 60 })],
    run() {},
    doc: { summary: 'Puts an author’s name on the workspace.', runtime: 'None. This is plain text. It’s not a signature, and it doesn’t prove who made the program.' },
  },
];

const compoundShell: ModuleDef = {
  type: 'compound', name: 'Apparatus', caption: 'Compound', category: 'Nucleus', family: 'apparatus', glyph: 'grid', size: 'square',
  inputs: [], outputs: [], params: [], run() {},
  doc: { summary: 'A reusable subsystem: a group of modules wrapped with defined inputs, outputs and exposed settings.', runtime: 'At run time the compound is expanded into its inner modules. Open it to inspect the inner graph.' },
};

// The 2D Graph and the 3D Graph sit in the Behavior section straight after the Display and the Meter Display (the library lists modules in this order).
const behaviorsWithGraphs: ModuleDef[] = (() => { const i = behaviors.findIndex((m) => m.type === 'meter'); return [...behaviors.slice(0, i + 1), graph2d, graph3d, ...behaviors.slice(i + 1)]; })();
// Renamed modules keep their old visible names as search keywords (see core/lexicon.ts); ids and saved data are untouched.
export const MODULES: ModuleDef[] = [...sensors, ...nuclei, ...thirdParty, ...behaviorsWithGraphs, ...places, ...nodes, ...strmods, ...baseData, ...logic, ...gates, ...timekeeping, ...quantities, ...files, ...actors, ...engines, algebraEngine, ...info, ...workspace].map(withLegacyKeywords);
const BY_TYPE = new Map(MODULES.map((m) => [m.type, m]));
/** Library view: the modules with their text in the current language. */
export const localizedModules = (): ModuleDef[] => MODULES.map(localizeDef);
export const isThirdParty = (type: string): boolean => BY_TYPE.get(type)?.category === 'Third-Party Nucleus';
export const CATEGORIES = ['Sensor', 'Nucleus', 'Third-Party Nucleus', 'Behavior', 'Node', 'String Modifiers', 'Base Data', 'Control Flow', 'Logic Gates', 'Timekeeping', 'Quantities', 'Files', 'Actors', 'Engines', 'Info', 'Workspace Settings'] as const;

// ---- setting pins -------------------------------------------------------------------------------------------
// Every setting of a module (number, choice, text, switch) also exists as an optional input pin. While a signal
// arrives on that pin it replaces the value chosen in the inspector; disconnect it and the inspector value is back.
// Pins are derived from the parameter schema, so a new parameter gets its pin for free.

export const SETTING_PREFIX = 'p:';
export const isSettingPort = (id: string) => id.startsWith(SETTING_PREFIX);
/** Minimum distance between neighbouring pins on one edge, in world pixels (a pin is 12 px long, hit radius is 10). */
export const PIN_SPACING = 24;
/** A node edge holding n pins needs (n + 1) × PIN_SPACING of length; a lone pin sits in the middle of any edge. */
const edgeNeed = (n: number, spacing = PIN_SPACING) => (n <= 1 ? 0 : Math.ceil(((n + 1) * spacing) / GRID) * GRID);
/** The spacing of the output pins of a module that sets `tightOutputs`: a pin is 12 px long and its hit radius is 10, so 22 px apart never overlap. */
export const TIGHT_OUTPUT_SPACING = 22;

const PIN_TYPE: Record<'number' | 'select' | 'text' | 'bool', PortType> = { number: 'num', select: 'text', text: 'text', bool: 'bool' };
const pinType = (p: ParamDef): PortType => p.pinType ?? (p.kind === 'number' && p.time ? 'any' : PIN_TYPE[p.kind as 'number']);

const joinText = (...parts: string[]) => parts.filter(Boolean).join(getLang() === 'en' ? ' ' : '');

function settingPin(p: ParamDef): PortDef | null {
  if (p.kind === 'action' || (p.hidden && !p.compatibility) || p.pin === false) return null;
  const hint =
    p.kind === 'number' && p.time ? tr('A time: text like 2h 40min or 1:30:00, or a number of {unit}. Anything from {min} to {max} is used as is, and anything outside that range is moved to the nearest limit.', { unit: p.time === 'ms' ? tr('milliseconds') : tr('seconds'), min: Number.isFinite(p.min) ? formatBase(p.min, p.time) : fmtBound(p.min), max: Number.isFinite(p.max) ? formatBase(p.max, p.time) : fmtBound(p.max) })
    : p.kind === 'number' && !Number.isFinite(p.min) && !Number.isFinite(p.max) ? tr('Any number, with as many digits as you like{unit}.', { unit: p.unit ? ' ' + p.unit : '' })
    : p.kind === 'number' ? tr('A number from {min} to {max}{unit}. Anything outside that range is clamped.', { min: fmtBound(p.min), max: fmtBound(p.max), unit: p.unit ? ' ' + p.unit : '' })
    : p.kind === 'bool' ? tr('True or false.')
    : p.kind === 'select' ? tr('Text, one of: {list}.', { list: p.options.map((o) => o.value).join(', ') })
    : p.kind === 'text' && (p.pinType === 'data' || p.pinType === 'nes') ? tr('An NES object (the NES output of an Equation, Matrix or Vector node): its first expression is used, a matrix or vector as it is. Text is read as the expression itself.')
    : '';
  return {
    id: SETTING_PREFIX + p.key, label: p.label, type: pinType(p), optional: true, param: p.key,
    doc: joinText(tr('Setting “{label}”. While connected, its signal replaces the value set in the inspector.', { label: p.label }), p.doc, hint),
  };
}

/** Append setting pins to a module and size the node so that no edge is crowded. */
function placeSettingPins(def: ModuleDef, params: ParamDef[]): ModuleDef {
  const withPin = params.filter((q) => settingPin(q));
  const pins = withPin.map((q) => settingPin(q)!);
  if (!pins.length && !def.dynamicPorts) return def;
  const base = def.dim ?? SIZES[def.size];
  const chip = def.size === 'chip';
  const cin: Record<Side, number> = { top: 0, bottom: 0, left: 0, right: 0 };
  const cout: Record<Side, number> = { top: 0, bottom: 0, left: 0, right: 0 };
  def.inputs.forEach((q) => cin[portSide(q, 'in')]++);
  def.outputs.forEach((q) => cout[portSide(q, 'out')]++);
  // Settings all go on one edge, in the order of the settings, so the next pin is always where the last one left off: the left
  // (the "auxiliary input" edge), or the top for chips, which are one row tall. The edge grows to hold them.
  const edge: Side = chip ? 'top' : 'left';
  const placed = pins.map((pin, i) => {
    const side = withPin[i].pinSide ?? edge;
    cin[side]++;
    return { ...pin, side };
  });
  const need = (s: Side) => Math.max(edgeNeed(cin[s]), edgeNeed(cout[s], def.tightOutputs ? TIGHT_OUTPUT_SPACING : PIN_SPACING));
  return {
    ...def,
    inputs: [...def.inputs, ...placed],
    paramPins: placed,
    dim: { w: Math.max(base.w, need('top'), need('bottom')), h: Math.max(base.h, need('left'), need('right')) },
  };
}

const settingCache = new WeakMap<ModuleDef, Map<string, ModuleDef>>();
function withSettingPins(def: ModuleDef, params: ParamDef[]): ModuleDef {
  // Modules whose choices depend on other settings (the Actors) list the choices in the key, so each variant keeps its own pin hints.
  // A setting that is hidden has no pin, so the same list with other settings hidden is another variant (the Color module's models).
  // A setting pin whose name follows the module's contents (the pin of a matrix or vector of the Linear Algebra Engine) is another variant when it is renamed.
  const sig = params.map((p) => (def.dynamicParams && p.kind === 'select' ? `${p.key}:${p.options.map((o) => o.value).join(',')}${p.hidden ? '!' : ''}` : p.hidden ? `${p.key}!${p.compatibility ? `pin${def.dynamicParams && p.kind === 'text' ? p.label : ''}` : ''}` : p.key)).join('|');
  let m = settingCache.get(def);
  if (!m) settingCache.set(def, (m = new Map()));
  let d = m.get(sig);
  if (!d) m.set(sig, (d = placeSettingPins(def, params)));
  return d;
}

const compoundCache = new WeakMap<CompoundDef, { lang: string; def: ModuleDef }>();

export function compoundModuleDef(cd: CompoundDef): ModuleDef {
  const hit = compoundCache.get(cd);
  if (hit && hit.lang === getLang()) return hit.def;
  const raw = rawCompoundDef(cd);
  const def = placeSettingPins(raw, raw.params);
  compoundCache.set(cd, { lang: getLang(), def });
  return def;
}

function rawCompoundDef(cd: CompoundDef): ModuleDef {
  const exposed: ParamDef[] = [];
  for (const e of cd.exposed) {
    const inner = cd.graph.nodes[e.nodeId];
    const idef = inner && BY_TYPE.get(inner.type);
    const pd = idef && paramDefsOf(idef, inner.params).find((p) => p.key === e.param);
    if (pd) exposed.push({ ...pd, key: e.key, label: e.label || tr(pd.label), default: inner.params[e.param] ?? (pd as any).default } as ParamDef);
  }
  return {
    ...compoundShell,
    name: cd.name,
    title: () => cd.name,
    inputs: cd.inputs.map((p) => ({ id: p.id, label: p.label, type: p.type, side: 'top' as Side, doc: `Feeds ${p.label} inside the compound.`, optional: true })),
    outputs: cd.outputs.map((p, i) => ({ id: p.id, label: p.label, type: p.type, side: (i === 0 ? 'bottom' : 'right') as Side, doc: `Output ${p.label} of the compound.` })),
    params: exposed,
    doc: { ...compoundShell.doc, summary: cd.description || compoundShell.doc.summary },
  };
}

export function getDef(type: string, compounds?: Record<string, CompoundDef>, params?: Params): ModuleDef | undefined {
  if (type === 'compound') {
    const cd = compounds?.[String(params?.def)];
    return cd ? compoundModuleDef(cd) : undefined;
  }
  const base = BY_TYPE.get(type);
  if (!base) return undefined;
  const def = withDynamicPorts(localizeDef(base), params ?? {});
  return withSettingPins(def, paramDefsOf(def, params ?? {}));
}

const portCache = new WeakMap<ModuleDef, Map<string, ModuleDef>>();
/** Modules whose pins depend on their settings (one pin per variable, per branch…): add those pins to the fixed ones. */
function withDynamicPorts(def: ModuleDef, params: Params): ModuleDef {
  if (!def.dynamicPorts) return def;
  const extra = def.dynamicPorts(params);
  const key = JSON.stringify([extra.inputs?.map((p) => [p.id, p.label, p.side]), extra.outputs?.map((p) => [p.id, p.label, p.side]), extra.without, extra.labels]);
  let m = portCache.get(def);
  if (!m) portCache.set(def, (m = new Map()));
  let d = m.get(key);
  if (!d) {
    const kept = (list: PortDef[]) => {
      const left = extra.without ? list.filter((p) => !extra.without!.includes(p.id)) : list;
      return extra.labels ? left.map((p) => (extra.labels![p.id] !== undefined ? { ...p, label: extra.labels![p.id]! } : p)) : left;
    };
    d = { ...def, inputs: [...kept(def.inputs), ...(extra.inputs ?? [])], outputs: [...kept(def.outputs), ...(extra.outputs ?? [])] };
    // A module with many changing variants must not grow the cache without end.
    if (m.size > 200) m.clear();
    m.set(key, d);
  }
  return d;
}

export function paramDefsOf(def: ModuleDef, params: Params): ParamDef[] {
  return def.dynamicParams ? def.dynamicParams(params) : def.params;
}

export function defaultParams(def: ModuleDef, params: Params = {}): Params {
  const out: Params = {};
  for (const p of paramDefsOf(def, params)) if (p.kind !== 'action') out[p.key] = (p as any).default;
  return out;
}

/** Validate and fill a parameter set against its schema. Unknown keys are dropped (except `def` on compounds). */
export function resolveParams(def: ModuleDef, rawParams: Params): Params {
  const raw = def.migrate ? def.migrate(rawParams) : rawParams;
  const out: Params = {};
  const nesOver: Params = {};
  const defs = paramDefsOf(def, raw);
  // Dynamic schemas depend on their selector, so resolve the selector first.
  for (const p of defs) {
    const v = raw[p.key];
    switch (p.kind) {
      case 'number': {
        // A number setting may hold the name of a variable (or an expression of them): it is kept as typed and filled in while the program runs.
        if (typeof v === 'string' && takesVars(p) && mentionsVar(v, refsOf(raw, p.key), keepOf(p))) { out[p.key] = v; break; }
        if (p.exact) {
          // Every digit is kept: a number a double holds exactly stays a number, a longer one is stored as its digits.
          const d: Dec | null = v === '' || v === null || v === undefined || typeof v === 'boolean' ? null : toDec(v);
          if (!d) { out[p.key] = p.default; break; }
          // A bound of ±Infinity means there is none.
          const lo = Number.isFinite(p.min) ? fromNumber(p.min) : null, hi = Number.isFinite(p.max) ? fromNumber(p.max) : null;
          const c = lo && cmp(d, lo) < 0 ? lo : hi && cmp(d, hi) > 0 ? hi : d;
          const packed = packDec(c);
          out[p.key] = typeof packed === 'number' ? packed : toPlain(packed);
          break;
        }
        // A time setting also takes text such as “2h 40min” (or SI-prefixed time like “3ks”), whatever unit the setting is held in.
        let x: number;
        if (p.time && typeof v === 'string') {
          const timed = parseDuration(v, p.time);
          if (timed.ok) {
            const u = toBaseUnit(timed.seconds, p.time);
            x = Number.isFinite(u) ? u : Number.isFinite(p.max) ? p.max : Number.MAX_VALUE;
          } else {
            const q = parseQuantity(v, 'time');
            if (q.ok && q.q && q.q.group === 'time' && q.q.base >= 0) {
              const u = toBaseUnit(q.q.base, p.time);
              x = Number.isFinite(u) ? u : Number.isFinite(p.max) ? p.max : Number.MAX_VALUE;
            } else x = NaN;
          }
        } else {
          x = typeof v === 'number' ? v : isDec(v) ? toNumber(v) : Number(v);
        }
        out[p.key] = Number.isFinite(x) && v !== '' && v !== null ? clamp(x, p.min, p.max) : p.default;
        break;
      }
      case 'select':
        out[p.key] = p.options.some((o) => o.value === v) ? v : p.default;
        break;
      case 'text':
        // A number sent to a text setting keeps every digit (it is not tidied), so a Decimal Value never loses any.
        // A setting whose pin takes an Equation reads the first expression of the Equation that arrives.
        if ((p.pinType === 'data' || p.pinType === 'nes') && isEquation(v) && p.nesKey && v.nes?.some(isObjectRow)) {
          // a matrix, a vector or a bar travels as structure, next to its text
          const e = encodeRows(p.nesMulti ? v.nes : v.nes.slice(0, 1));
          out[p.key] = e.text.slice(0, p.maxLength ?? 2000);
          nesOver[p.nesKey] = e.json;
          break;
        }
        out[p.key] = (p.pinType === 'data' || p.pinType === 'nes') && isEquation(v) ? (v.exprs[0] ?? p.default).slice(0, p.maxLength ?? 2000) : typeof v === 'string' ? v.slice(0, p.maxLength ?? 2000) : typeof v === 'number' && Number.isFinite(v) ? numText(v).slice(0, p.maxLength ?? 2000) : isDec(v) ? toPlain(v).slice(0, p.maxLength ?? 2000) : p.default;
        break;
      case 'bool':
        out[p.key] = typeof v === 'boolean' ? v : p.default;
        break;
      case 'action':
        break;
    }
  }
  Object.assign(out, nesOver);
  if (raw.def !== undefined) out.def = raw.def;
  // The variables the user referenced in this module's settings (see globals.ts).
  const refs = cleanRefs(raw[REF_KEY]);
  if (refs) out[REF_KEY] = refs;
  return out;
}

export const nodeSize = (def: ModuleDef) => def.dim ?? SIZES[def.size];
// A module that changes size with its settings keeps its square shape built on the base size, grown for its pins (never on the widened one).
const baseSize = (def: ModuleDef) => (def.dimFor ? { w: SIZES[def.size].w, h: Math.max(SIZES[def.size].h, def.dim?.h ?? 0) } : nodeSize(def));

/** The shape a squarable module takes when its node is switched to the square shape: the longer side sets both sides. */
export const squareSize = (def: ModuleDef) => { if (def.squareDim) return def.squareDim; const s = baseSize(def); const side = Math.max(s.w, s.h); return { w: side, h: side }; };

/** True when this node is drawn in its square shape. */
export const isSquare = (node: { sq?: boolean } | undefined, def: ModuleDef | undefined) => !!(node?.sq && def?.squarable);

/** The size a node is really drawn at: its module's size, or the square shape when the node has been switched to it. */
export const nodeDims = (node: { sq?: boolean; params?: Params } | undefined, def: ModuleDef) => (isSquare(node, def) ? squareSize(def) : narrowed(node, def) ?? nodeSize(def));
function narrowed(node: { params?: Params } | undefined, def: ModuleDef) { const d = node?.params && def.dimFor?.(node.params); return d ? { w: d.w, h: Math.max(d.h, def.dim?.h ?? 0) } : undefined; }

export function portList(def: ModuleDef, dir: 'in' | 'out'): PortDef[] {
  return dir === 'in' ? def.inputs : def.outputs;
}
export function portSide(p: PortDef, dir: 'in' | 'out'): Side {
  return p.side ?? (dir === 'in' ? 'top' : 'bottom');
}

/** Absolute world position of a port's centre. Analytic, so wires never depend on DOM measurement. */
export function portPosition(node: NodeInst, def: ModuleDef, portId: string, dir: 'in' | 'out', dims?: { w: number; h: number }): { x: number; y: number; side: Side } | null {
  const list = portList(def, dir);
  const port = list.find((p) => p.id === portId);
  if (!port) return null;
  const side = portSide(port, dir);
  const group = list.filter((p) => portSide(p, dir) === side);
  const i = group.indexOf(port);
  const { w, h } = dims ?? nodeDims(node, def);
  const f = (i + 1) / (group.length + 1);
  switch (side) {
    case 'top': return { x: node.x + w * f, y: node.y, side };
    case 'bottom': return { x: node.x + w * f, y: node.y + h, side };
    case 'left': return { x: node.x, y: node.y + h * f, side };
    case 'right': return { x: node.x + w, y: node.y + h * f, side };
  }
}

export function nodeTitle(def: ModuleDef, params: Params): string {
  return def.title ? def.title(params) : def.name;
}

/** Shorter wording for module names that do not fit on the node's title row. Display only: the module's name is unchanged. */
const FACE_NAMES: Record<string, string> = {
  'actor-numfmt': 'Formatter',
  'qty-combined': 'Combined',
  'qty-catalytic': 'Cat. activity',
  'qty-density': 'Flux density',
  'qty-rotation': 'Rotation speed',
  'qty-luminous': 'Intensity',
  'qty-substance': 'Sub. amount',
  'qty-current': 'Current',
};

/** The title drawn on the module itself (workspace and library): the short wording where there is one, in English. */
export function faceTitle(def: ModuleDef, params: Params): string {
  return faceName(def) ?? nodeTitle(def, params);
}

/** The short wording for a module's name, or undefined when the full name fits. */
export function faceName(def: ModuleDef): string | undefined {
  return getLang() === 'en' ? FACE_NAMES[def.type] : undefined;
}
