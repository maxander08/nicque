// Core data model for Nicque. Pure data, no browser objects.
import type { Dec } from './decimal';

export type PortType = 'num' | 'bool' | 'text' | 'image' | 'data' | 'nes' | 'any';
export type Side = 'top' | 'bottom' | 'left' | 'right';

export interface PortDef {
  id: string;
  label: string;
  type: PortType;
  side?: Side;
  doc: string;
  /** Input only. Optional inputs never block evaluation when they have no signal. */
  optional?: boolean;
  /** Input only. Set on a "setting pin": the key of the parameter this pin overrides while it carries a signal. */
  param?: string;
}

export interface SelectOption {
  value: string;
  label: string;
}

interface ParamBase {
  key: string;
  label: string;
  doc: string;
  hidden?: boolean;
  /** A hidden compatibility setting that still needs its old setting pin while a saved project is being migrated. */
  compatibility?: boolean;
  /** Settings generated from the module's contents (the value of each variable of an expression) form a group: the inspector sets a heading above the first. */
  group?: 'variables';
  /** Leave the “Range … to …” line out of the inspector (a count that has no upper limit). */
  hideRange?: boolean;
  /** Set to false for parameters that must not get a setting pin (e.g. ones that change the pin set itself). */
  pin?: false;
  /** Forces the setting pin onto this edge instead of the automatic placement (top first for chips, left first otherwise). */
  pinSide?: Side;
  /** The type of the setting pin when it differs from the one the kind gives it (a text setting whose pin takes an NES object). */
  pinType?: PortType;
  /**
   * Global variables: in a number or text setting the user may reference a defined variable (by accepting the suggestion made while typing its name),
   * and a reference is filled in while the program runs. A name that is not referenced is plain text.
   * true keeps a setting out of that (a variable's own name, a condition that reads variables itself); a list keeps only those names (an Equation's x and t).
   */
  noVars?: boolean | string[];
  /** The module reads variables in this setting itself (a condition): the user can reference them here, but the generic fill leaves the text alone. */
  ownVars?: boolean;
  /** A setting that names or defines a variable: the inspector doesn't offer the variables for it. */
  noSuggest?: boolean;
  /**
   * A number that is a lower or upper limit and has an “infinity” switch of its own (the key of a bool setting right below it).
   * While that switch is on, the limit is −∞ (a minimum) or +∞ (a maximum): the number is not used, and the inspector greys it out.
   */
  unboundedBy?: string;
}
export type ParamDef =
  | (ParamBase & { kind: 'number'; min: number; max: number; /** The stretch of values a slider covers when the setting has no upper (or lower) limit of its own: the number can still be typed beyond it. */ span?: [number, number]; step: number; default: number; unit?: string; /** A duration: shown and typed as “2 h 40 min”, held as a plain number in this unit (seconds or milliseconds). */ time?: 's' | 'ms'; /** The setting may hold any number of digits (kept as text when a double cannot hold them). Read it with ctx.dec(). */ exact?: boolean })
  | (ParamBase & { kind: 'select'; options: SelectOption[]; default: string })
  | (ParamBase & { kind: 'text'; default: string; /** This text is an equation edited with NES; the key names the hidden setting that stores its structure. */ nesKey?: string; /** The setting holds a list of expressions, one per line. */ nesMulti?: boolean; /** The expression is one number (an amount): x and t are not variables there, and a mistake is reported under the editor. */ scalar?: boolean; /** The expression is a span of time (2 h 40 min): its editor has the time keys, and units are symbols of their own class. */ duration?: boolean; multiline?: boolean; maxLength?: number; placeholder?: string; /** Autocomplete suggestions offered by the inspector. The value is still free text. */ suggest?: () => string[] })
  | (ParamBase & { kind: 'bool'; default: boolean })
  | (ParamBase & { kind: 'action'; command: string });

export type Params = Record<string, unknown>;

export interface ImageSig {
  w: number;
  h: number;
  data: Uint8ClampedArray; // RGBA
}

/** A value travelling on a connection. `s` is signal strength (0..1+), `t` the simulation time of emission. */
export interface Signal {
  v: unknown;
  s: number;
  t: number;
}

export interface NodeInst {
  id: string;
  type: string;
  x: number;
  y: number;
  params: Params;
  disabled?: boolean;
  /** Shown in the square shape (only for modules marked `squarable`). Default shape when absent. */
  sq?: boolean;
}

export interface Edge {
  id: string;
  from: string;
  fromPort: string;
  to: string;
  toPort: string;
  /** Strength multiplier applied to every signal on this connection. */
  weight: number;
  /** Propagation latency in simulation milliseconds. */
  delay: number;
  enabled: boolean;
}

export interface Graph {
  nodes: Record<string, NodeInst>;
  edges: Record<string, Edge>;
}

export interface CompoundPort {
  id: string;
  label: string;
  type: PortType;
  nodeId: string;
  port: string;
}
export interface ExposedParam {
  key: string;
  label: string;
  nodeId: string;
  param: string;
}
export interface CompoundDef {
  id: string;
  name: string;
  description: string;
  graph: Graph;
  inputs: CompoundPort[];
  outputs: CompoundPort[];
  exposed: ExposedParam[];
}

export interface Project {
  format: 'nicque';
  version: 1;
  /** 2 once variable references are explicit (see globals.ts). Absent in programs saved before. */
  varRefs?: 2;
  id: string;
  name: string;
  description: string;
  author: string;
  created: number;
  modified: number;
  graph: Graph;
  compounds: Record<string, CompoundDef>;
  view?: { x: number; y: number; k: number };
}

export type Diagnostic = {
  level: 'error' | 'warn' | 'info';
  nodeId?: string;
  message: string;
};

export type NodeSize = 'chip' | 'small' | 'square' | 'tall' | 'wide';
export const SIZES: Record<NodeSize, { w: number; h: number }> = {
  chip: { w: 144, h: 36 },
  small: { w: 144, h: 84 },
  square: { w: 144, h: 132 },
  tall: { w: 144, h: 180 },
  wide: { w: 300, h: 132 },
};
export const GRID = 12;

export type Family =
  | 'sensor'
  | 'sense'
  | 'knowledge'
  | 'attention'
  | 'fear'
  | 'memory'
  | 'apparatus'
  | 'emotion'
  | 'behavior'
  | 'projector'
  | 'node'
  | 'strmod'
  | 'data'
  | 'timekeeping'
  | 'quantity'
  | 'file'
  | 'actor'
  | 'engine'
  | 'logic'
  | 'gate'
  | 'applemusic'
  | 'spotify'
  | 'tidal'
  | 'youtubemusic'
  | 'deezer'
  | 'soundcloud'
  | 'youtube'
  | 'vimeo'
  | 'x'
  | 'instagram'
  | 'tiktok'
  | 'info'
  | 'workspace';

export type Category = 'Sensor' | 'Nucleus' | 'Third-Party Nucleus' | 'Behavior' | 'Node' | 'String Modifiers' | 'Base Data' | 'Control Flow' | 'Logic Gates' | 'Timekeeping' | 'Quantities' | 'Files' | 'Actors' | 'Engines' | 'Info' | 'Workspace Settings';

/** A pair of + / − buttons on a module that holds a list of things (variables, branches, conditions…). The count has no upper limit. */
export interface ListStepper {
  /** The count setting this button changes. */
  key: string;
  /** The letter on the button group. */
  glyph: string;
  label: string;
  less: string;
  more: string;
  min: number;
}

export interface ModuleDoc {
  summary: string;
  runtime: string;
  errors?: string[];
  examples?: string[];
}

export interface Ctx {
  readonly time: number;
  /** ms since this node last ran. */
  readonly dt: number;
  readonly tickMs: number;
  readonly reason: 'init' | 'input' | 'wake' | 'inject' | 'command';
  readonly params: Params;
  readonly state: Record<string, any>;
  readonly injected: Record<string, unknown> | undefined;
  readonly command: string | undefined;
  /** Aggregate strength of the present inputs (max), 1 when none. */
  readonly strength: number;
  get(port: string): any;
  sig(port: string): Signal | undefined;
  has(port: string): boolean;
  changed(port: string): boolean;
  num(key: string): number;
  /** A number setting with every digit it was given, as an exact decimal. */
  dec(key: string): Dec;
  str(key: string): string;
  bool(key: string): boolean;
  emit(port: string, value: unknown, strength?: number, event?: boolean): void;
  emitLater(port: string, value: unknown, ms: number, strength?: number): void;
  wake(ms: number): void;
  rand(): number;
  /** Publish this module's variables (name → value) so every module in the program can read them. */
  setVars(entries: [string, unknown][]): void;
  /** The value of a variable defined anywhere in the program. */
  getVar(name: string): { found: boolean; value: unknown };
  /** Run this module again after the next tick in which any variable changed (for modules that read variables). */
  watchVars(): void;
  view(v: Record<string, unknown>): void;
  warn(msg: string): void;
  fail(msg: string): void;
}

export interface ModuleDef {
  type: string;
  name: string;
  caption: string;
  category: Category;
  family: Family;
  glyph: string;
  size: NodeSize;
  /** Output pins sit TIGHT_OUTPUT_SPACING apart instead of PIN_SPACING, so a module with many outputs (Color) can keep the Display's size. */
  tightOutputs?: boolean;
  /** The module can be toggled between its default shape and a square one (a button on the node). */
  squarable?: boolean;
  /** The exact size of the square shape, when it is not derived from the module's own size (the graph nodes take the Calculus Engine's square). */
  squareDim?: { w: number; h: number };
  /** Short title shown on the node. Defaults to name. */
  title?: (p: Params) => string;
  chip?: (p: Params) => string;
  inputs: PortDef[];
  outputs: PortDef[];
  params: ParamDef[];
  dynamicParams?: (p: Params) => ParamDef[];
  /**
   * Pins that depend on the settings (one per variable, one per branch…). They follow the fixed `inputs` and `outputs`.
   * `without` names fixed pins (inputs or outputs) that the module doesn't have for these settings, like the B pin of a Math function of one operand.
   */
  dynamicPorts?: (p: Params) => { inputs?: PortDef[]; outputs?: PortDef[]; without?: string[]; /** New labels for fixed pins, by pin id (the Equation's y(x) output is named after its variables: y(a,b)). The pins keep their place and their id. */ labels?: Record<string, string> };
  /** “+ / −” buttons drawn on the module's face: each one changes a count setting, and with it the pins. */
  steppers?: ListStepper[];
  /** Rewrites settings saved by an older version of the module into the current ones, before they are validated. */
  migrate?: (raw: Params) => Params;
  /** Module holds state or time: feedback loops through it are legal. */
  delaying?: boolean;
  /** Inputs of type “any” that stand for one value each (an inverter's number, a comparator's operands): a list arriving there is worked through item by item, like on a number, true/false or text input. */
  operands?: string[];
  /** Evaluate once on start even without input (sources/constants). */
  source?: boolean;
  run: (c: Ctx) => void;
  doc: ModuleDoc;
  /** Sensor source needing browser permission/hardware. */
  keywords?: string;
  /** Derived (registry): rendered size when setting pins make the node larger than its `size` preset. */
  dim?: { w: number; h: number };
  /** The size the module has for its current settings, when that differs from `dim` / `size` (the Calculus Engine grows to hold its expressions). */
  dimFor?: (p: Params) => { w: number; h: number } | undefined;
  /** Derived (registry): the setting pins appended to `inputs`. */
  paramPins?: PortDef[];
}

export interface FlatEdge extends Edge {
  orig: string;
  deferred?: boolean;
  blocked?: boolean;
}
export interface FlatGraph {
  nodes: Record<string, NodeInst>;
  edges: FlatEdge[];
  diagnostics: Diagnostic[];
}
