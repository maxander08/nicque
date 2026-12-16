import type { ParamDef, PortDef, PortType, Side } from '../types';

/**
 * A number setting. One measured in seconds or milliseconds is a duration: the inspector takes it as “2 h 40 min”, a setting pin takes that text too.
 *
 * Nicque is limited only by the human brain, so a setting has no largest value and (when it can be negative) no smallest one: the stated
 * `max` is never a limit. What stays is
 *  - a lower bound that is a floor (a period cannot be shorter than 20 ms, a count cannot be below 1), and
 *  - a closed scale (`o.closed`): a setting whose meaning ends there (a fraction of 0 to 1, a percentage, a digit base), which keeps both ends.
 * The range the arguments describe is kept as the `span` of the slider, so a setting that had a slider still has one while the number
 * itself can be typed far beyond it. `o.floor` keeps a negative lower bound that is a meaning rather than a limit (−1 = “all”).
 */
export interface NumOpts { closed?: boolean; floor?: boolean }
export const num = (key: string, label: string, def: number, min: number, max: number, step: number, doc: string, unit?: string, o: NumOpts = {}): ParamDef => ({
  key, label, kind: 'number', default: def,
  min: o.closed || o.floor || min >= 0 ? min : -Infinity,
  max: o.closed ? max : Infinity,
  ...(!o.closed && max - min <= 100000 ? { span: [min, max] as [number, number] } : {}),
  step, doc, unit, ...(unit === 's' || unit === 'ms' ? { time: unit } : {}),
});
/**
 * A number setting that keeps every digit typed into it (see ParamDef.exact), however many, and has no largest or smallest value:
 * only a setting that cannot be negative (a lower bound of 0 or more) keeps its lower bound.
 */
export const dnum = (key: string, label: string, def: number, min: number, _max: number, step: number, doc: string, unit?: string): ParamDef => ({
  key, label, kind: 'number', default: def, min: min >= 0 ? min : -Infinity, max: Infinity, step, doc, unit, exact: true,
});
export const sel = (key: string, label: string, def: string, options: [string, string][], doc: string): ParamDef => ({
  key, label, kind: 'select', default: def, options: options.map(([value, l]) => ({ value, label: l })), doc,
});
export const txt = (key: string, label: string, def: string, doc: string, o: { multiline?: boolean; hidden?: boolean; maxLength?: number; placeholder?: string; suggest?: () => string[] } = {}): ParamDef => ({
  key, label, kind: 'text', default: def, doc, multiline: o.multiline, hidden: o.hidden, maxLength: o.maxLength ?? 2000, placeholder: o.placeholder, suggest: o.suggest,
});
export const bol = (key: string, label: string, def: boolean, doc: string): ParamDef => ({ key, label, kind: 'bool', default: def, doc });
/**
 * The “infinity” switch that sits right below a minimum (−∞) or a maximum (+∞). It is a setting like any other, so it has its own
 * setting pin (true/false). Put it straight after the number and mark that number with `limit(…)`.
 */
export const infinity = (key: string, label: string, doc: string): ParamDef => bol(key, label, false, doc);
/** Marks a number setting as a limit that the switch `toggle` can set to infinity. */
export const limit = (p: ParamDef, toggle: string): ParamDef => ({ ...p, unboundedBy: toggle });
/**
 * “Show details”: a setting (so it also has a setting pin) that adds the secondary lines to the node's face. A module's face
 * shows only what matters at a glance; a signal on this pin, or the switch in the inspector, brings the rest out.
 * `what` names the extra lines, as in “the date and UTC offset”.
 */
export const details = (what: string): ParamDef => bol('details', 'Show details', false, `Also show ${what} on the node. Leave it off to keep the node’s face short, since the same information is always there on the output pins and in the inspector.`);
export const act = (key: string, label: string, command: string, doc: string): ParamDef => ({ key, label, kind: 'action', command, doc });

export const inp = (id: string, label: string, type: PortType, doc: string, side: Side = 'top', optional = false): PortDef => ({ id, label, type, doc, side, optional });
export const out = (id: string, label: string, type: PortType, doc: string, side: Side = 'bottom'): PortDef => ({ id, label, type, doc, side });

export const RATE = (def = 5) => num('rate', 'Sample rate', def, 0.5, 30, 0.5, 'How many samples per second the source makes, in simulation time.', 'Hz');

/**
 * The four output pins that split a time into its elements, laid out like the World Clock's: Hours, Minutes, Seconds and
 * Milliseconds on the right edge. `what` names the time they describe, as in “time left”.
 */
export const timeParts = (what: string, side: Side = 'right'): PortDef[] => [
  out('hour', 'Hours', 'num', `Whole hours of the ${what}. Hours don’t wrap at 24, so a day and two hours is 26.`, side),
  out('minute', 'Minutes', 'num', `Minutes of the ${what}, 0–59.`, side),
  out('second', 'Seconds', 'num', `Seconds of the ${what}, 0–59.`, side),
  out('millisecond', 'Milliseconds', 'num', `Milliseconds of the ${what}, 0–999. They refresh every tick while the module is running.`, side),
];
