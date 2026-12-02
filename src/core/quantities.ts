// Quantities: an amount of something, written <amount><unit> (for example 2.5km, 101.325kPa, 300K).
// Pure data and maths, no browser objects. The Quantities modules in ./modules/quantities.ts are built from this table.

import { leadExp, parseDec, toPlain, type Dec } from './decimal';
import { isZero } from './decmath';
import { fromBaseExact, toBaseExact, unitScale, type Scale } from './exactqty';

/** The 24 SI prefixes, largest first. Every unit below accepts every one of them. */
export interface Prefix { sym: string; name: string; exp: number }
export const PREFIXES: Prefix[] = [
  { sym: 'Q', name: 'quetta', exp: 30 }, { sym: 'R', name: 'ronna', exp: 27 }, { sym: 'Y', name: 'yotta', exp: 24 }, { sym: 'Z', name: 'zetta', exp: 21 },
  { sym: 'E', name: 'exa', exp: 18 }, { sym: 'P', name: 'peta', exp: 15 }, { sym: 'T', name: 'tera', exp: 12 }, { sym: 'G', name: 'giga', exp: 9 },
  { sym: 'M', name: 'mega', exp: 6 }, { sym: 'k', name: 'kilo', exp: 3 }, { sym: 'h', name: 'hecto', exp: 2 }, { sym: 'da', name: 'deca', exp: 1 },
  { sym: 'd', name: 'deci', exp: -1 }, { sym: 'c', name: 'centi', exp: -2 }, { sym: 'm', name: 'milli', exp: -3 }, { sym: 'μ', name: 'micro', exp: -6 },
  { sym: 'n', name: 'nano', exp: -9 }, { sym: 'p', name: 'pico', exp: -12 }, { sym: 'f', name: 'femto', exp: -15 }, { sym: 'a', name: 'atto', exp: -18 },
  { sym: 'z', name: 'zepto', exp: -21 }, { sym: 'y', name: 'yocto', exp: -24 }, { sym: 'r', name: 'ronto', exp: -27 }, { sym: 'q', name: 'quecto', exp: -30 },
];

/** Prefix symbol → power of ten. The empty symbol is "no prefix". */
export const PREFIX_EXP: Record<string, number> = Object.fromEntries([['', 0], ...PREFIXES.map((p) => [p.sym, p.exp])]);

/** The prefixes that step by a factor of 1000 (and no prefix): the ones "auto" chooses from. */
const ENGINEERING: [number, string][] = PREFIXES.filter((p) => p.exp % 3 === 0).map((p) => [p.exp, p.sym] as [number, string]).concat([[0, '']]);
const ENG_SYM = new Map(ENGINEERING);

export interface UnitDef {
  sym: string;
  name: string;
  /** Which family of quantity it measures. Only units of one group convert into each other. */
  group: string;
  /** Size of one unit, expressed in the coherent SI unit of its group (see GROUPS). */
  factor: number;
  /** Added after scaling: how far zero of this unit is above zero of the SI unit. Only the temperature scales that do not start at absolute zero have one. */
  offset?: number;
}

export interface Group { id: string; base: string; baseName: string }

/** One entry per kind of quantity. `base` is the coherent SI unit in which every value of the group is held. */
export const GROUPS: Group[] = [
  { id: 'time', base: 's', baseName: 'second' }, { id: 'length', base: 'm', baseName: 'metre' }, { id: 'mass', base: 'kg', baseName: 'kilogram' },
  { id: 'current', base: 'A', baseName: 'ampere' }, { id: 'temperature', base: 'K', baseName: 'kelvin' }, { id: 'substance', base: 'mol', baseName: 'mole' },
  { id: 'luminous', base: 'cd', baseName: 'candela' }, { id: 'angle', base: 'rad', baseName: 'radian' }, { id: 'solid', base: 'sr', baseName: 'steradian' },
  { id: 'frequency', base: 'Hz', baseName: 'hertz' }, { id: 'force', base: 'N', baseName: 'newton' }, { id: 'pressure', base: 'Pa', baseName: 'pascal' },
  { id: 'energy', base: 'J', baseName: 'joule' }, { id: 'power', base: 'W', baseName: 'watt' }, { id: 'charge', base: 'C', baseName: 'coulomb' },
  { id: 'voltage', base: 'V', baseName: 'volt' }, { id: 'capacitance', base: 'F', baseName: 'farad' }, { id: 'resistance', base: 'Ω', baseName: 'ohm' },
  { id: 'conductance', base: 'S', baseName: 'siemens' }, { id: 'flux', base: 'Wb', baseName: 'weber' }, { id: 'density', base: 'T', baseName: 'tesla' },
  { id: 'inductance', base: 'H', baseName: 'henry' }, { id: 'lumflux', base: 'lm', baseName: 'lumen' }, { id: 'illuminance', base: 'lx', baseName: 'lux' },
  { id: 'activity', base: 'Bq', baseName: 'becquerel' }, { id: 'dose', base: 'Gy', baseName: 'gray' }, { id: 'equivalent', base: 'Sv', baseName: 'sievert' },
  { id: 'catalytic', base: 'kat', baseName: 'katal' }, { id: 'volume', base: 'm³', baseName: 'cubic metre' }, { id: 'field', base: 'A/m', baseName: 'ampere per metre' },
  { id: 'kinematic', base: 'm²/s', baseName: 'square metre per second' }, { id: 'dynamic', base: 'Pa·s', baseName: 'pascal second' },
  { id: 'acceleration', base: 'm/s²', baseName: 'metre per second squared' }, { id: 'exposure', base: 'C/kg', baseName: 'coulomb per kilogram' },
  { id: 'speed', base: 'm/s', baseName: 'metre per second' },
];
export const GROUP_BY_ID = new Map(GROUPS.map((g) => [g.id, g]));

const U = (sym: string, name: string, group: string, factor: number, offset?: number): UnitDef => ({ sym, name, group, factor, offset });

/**
 * Every unit the Quantities section knows. Each one takes every SI prefix: the prefix scales the unit, so 1 mmHg is
 * 133.322… Pa and 1 kmmHg is 1000 mmHg. Mass is held in kilograms, so the gram is the unit that takes the prefix
 * (k + g = kg). The Celsius scale keeps its offset: 25 °C is 298.15 K.
 */
export const UNITS: UnitDef[] = [
  // SI base units
  U('s', 'second', 'time', 1), U('m', 'metre', 'length', 1), U('g', 'gram (kg = kilogram)', 'mass', 1e-3), U('A', 'ampere', 'current', 1),
  U('K', 'kelvin', 'temperature', 1), U('mol', 'mole', 'substance', 1), U('cd', 'candela', 'luminous', 1),
  // SI derived units
  U('rad', 'radian', 'angle', 1), U('sr', 'steradian', 'solid', 1), U('Hz', 'hertz', 'frequency', 1), U('N', 'newton', 'force', 1),
  U('Pa', 'pascal', 'pressure', 1), U('J', 'joule', 'energy', 1), U('W', 'watt', 'power', 1), U('C', 'coulomb', 'charge', 1),
  U('V', 'volt', 'voltage', 1), U('F', 'farad', 'capacitance', 1), U('Ω', 'ohm', 'resistance', 1), U('S', 'siemens', 'conductance', 1),
  U('Wb', 'weber', 'flux', 1), U('T', 'tesla', 'density', 1), U('H', 'henry', 'inductance', 1), U('°C', 'degree Celsius', 'temperature', 1, 273.15),
  U('lm', 'lumen', 'lumflux', 1), U('lx', 'lux', 'illuminance', 1), U('Bq', 'becquerel', 'activity', 1), U('Gy', 'gray', 'dose', 1),
  U('Sv', 'sievert', 'equivalent', 1), U('kat', 'katal', 'catalytic', 1),
  // accepted for use with the SI
  U('min', 'minute', 'time', 60), U('h', 'hour', 'time', 3600), U('d', 'day', 'time', 86400), U('a', 'year (Julian, 365.25 d)', 'time', 31557600),
  U('t', 'tonne', 'mass', 1000), U('L', 'litre', 'volume', 1e-3), U('eV', 'electronvolt', 'energy', 1.602176634e-19),
  U('u', 'unified atomic mass unit', 'mass', 1.66053906892e-27), U('Da', 'dalton', 'mass', 1.66053906892e-27),
  U('au', 'astronomical unit', 'length', 149597870700), U('pc', 'parsec', 'length', 3.0856775814913673e16), U('Å', 'ångström', 'length', 1e-10),
  // other units in common use
  U('bar', 'bar', 'pressure', 1e5), U('atm', 'standard atmosphere', 'pressure', 101325), U('cal', 'calorie (thermochemical)', 'energy', 4.184),
  U('dyn', 'dyne', 'force', 1e-5), U('erg', 'erg', 'energy', 1e-7), U('G', 'gauss', 'density', 1e-4), U('Mx', 'maxwell', 'flux', 1e-8),
  U('Oe', 'oersted', 'field', 1000 / (4 * Math.PI)), U('St', 'stokes', 'kinematic', 1e-4), U('P', 'poise', 'dynamic', 0.1),
  U('Gal', 'gal', 'acceleration', 0.01), U('Ci', 'curie', 'activity', 3.7e10), U('R', 'roentgen', 'exposure', 2.58e-4),
  U('rem', 'rem', 'equivalent', 0.01), U('Torr', 'torr', 'pressure', 101325 / 760), U('mmHg', 'millimetre of mercury', 'pressure', 133.322387415),
  U('kn', 'knot', 'speed', 1852 / 3600), U('mph', 'mile per hour', 'speed', 0.44704), U('rpm', 'revolution per minute', 'frequency', 1 / 60),
];

/**
 * Niche, historical and regional units, offered by the Quantities modules on top of the table above. They are kept apart from
 * UNITS because UNITS is the part every table shares; the Unit Converter and the Combined Quantity module (core/units.ts) append all of these
 * as well, so every unit listed here converts there too.
 * Like every other unit they take every SI prefix (so 1 kgf is 1 k + gf, and 1 mmol/s is 1 m + mol/s); where a prefix on a
 * unit would spell another unit of the same kind (nmi, ct), the unit has a spelling that does not (NM, carat).
 */
const AB = 1e-9; // the abohm: the CGS electromagnetic family is 10^n times the SI unit
const stat = 1 / 2.99792458e9; // the CGS electrostatic family: one statcoulomb is this many coulombs
export const NICHE_UNITS: UnitDef[] = [
  // temperature scales: kelvin = amount × factor + offset
  U('°F', 'degree Fahrenheit', 'temperature', 5 / 9, (459.67 * 5) / 9), U('°Ra', 'degree Rankine', 'temperature', 5 / 9),
  U('°Ré', 'degree Réaumur', 'temperature', 1.25, 273.15), U('°De', 'degree Delisle', 'temperature', -2 / 3, 373.15),
  U('°N', 'degree Newton', 'temperature', 100 / 33, 273.15), U('°Rø', 'degree Rømer', 'temperature', 40 / 21, 273.15 - (7.5 * 40) / 21),
  // time
  U('wk', 'week', 'time', 604800), U('fn', 'fortnight', 'time', 1209600), U('mo', 'month (mean Gregorian, 30.436875 d)', 'time', 2629746),
  U('dec', 'decade (10 Julian years)', 'time', 315576000), U('cy', 'century (100 Julian years)', 'time', 3155760000),
  U('shake', 'shake', 'time', 1e-8), U('tP', 'Planck time', 'time', 5.391247e-44),
  // length
  U('in', 'inch', 'length', 0.0254), U('ft', 'foot', 'length', 0.3048), U('yd', 'yard', 'length', 0.9144), U('mi', 'mile', 'length', 1609.344),
  U('NM', 'nautical mile', 'length', 1852), U('ly', 'light-year', 'length', 9460730472580800), U('ls', 'light-second', 'length', 299792458),
  U('a₀', 'Bohr radius', 'length', 5.29177210903e-11), U('lP', 'Planck length', 'length', 1.616255e-35), U('mil', 'mil (thou)', 'length', 2.54e-5),
  U('ftm', 'fathom', 'length', 1.8288), U('rod', 'rod', 'length', 5.0292), U('ch', 'chain', 'length', 20.1168), U('fur', 'furlong', 'length', 201.168),
  U('lea', 'league', 'length', 4828.032), U('hh', 'hand', 'length', 0.1016),
  // mass
  U('lb', 'pound', 'mass', 0.45359237), U('oz', 'ounce', 'mass', 0.028349523125), U('st', 'stone', 'mass', 6.35029318), U('carat', 'carat', 'mass', 2e-4),
  U('gr', 'grain', 'mass', 6.479891e-5), U('dr', 'dram (avoirdupois)', 'mass', 1.7718451953125e-3), U('ozt', 'troy ounce', 'mass', 0.0311034768),
  U('dwt', 'pennyweight', 'mass', 1.55517384e-3), U('slug', 'slug', 'mass', 14.59390294), U('ton', 'short ton (US, 2000 lb)', 'mass', 907.18474),
  U('LT', 'long ton (UK, 2240 lb)', 'mass', 1016.0469088), U('me', 'electron mass', 'mass', 9.1093837015e-31), U('Msun', 'solar mass', 'mass', 1.98841e30),
  // electric current
  U('Bi', 'biot (abampere)', 'current', 10), U('statA', 'statampere', 'current', stat),
  // amount of substance
  U('lbmol', 'pound-mole', 'substance', 453.59237), U('ent', 'elementary entity (atom, molecule)', 'substance', 1 / 6.02214076e23),
  // luminous intensity
  U('hk', 'Hefner candle', 'luminous', 0.903), U('cp', 'candlepower', 'luminous', 0.981),
  // plane and solid angle
  U('°', 'degree of arc', 'angle', Math.PI / 180), U('arcmin', 'arcminute', 'angle', Math.PI / 10800), U('arcsec', 'arcsecond', 'angle', Math.PI / 648000),
  U('gon', 'gradian (gon)', 'angle', Math.PI / 200), U('rev', 'revolution', 'angle', 2 * Math.PI),
  U('deg²', 'square degree', 'solid', (Math.PI / 180) ** 2), U('sp', 'spat (4π sr)', 'solid', 4 * Math.PI),
  // frequency
  U('bpm', 'beat per minute', 'frequency', 1 / 60), U('rps', 'revolution per second', 'frequency', 1), U('rad/s', 'radian per second', 'frequency', 1 / (2 * Math.PI)),
  U('°/s', 'degree per second', 'frequency', 1 / 360), U('rph', 'revolution per hour', 'frequency', 1 / 3600),
  // force
  U('lbf', 'pound-force', 'force', 4.4482216152605), U('gf', 'gram-force (kgf = kilogram-force)', 'force', 9.80665e-3), U('ozf', 'ounce-force', 'force', 0.27801385095),
  U('pdl', 'poundal', 'force', 0.138254954376), U('kip', 'kip (kilopound-force)', 'force', 4448.2216152605), U('sn', 'sthène', 'force', 1000),
  // pressure
  U('psi', 'pound per square inch', 'pressure', 6894.757293168), U('psf', 'pound per square foot', 'pressure', 47.88025898033584),
  U('inHg', 'inch of mercury', 'pressure', 3386.389), U('inH₂O', 'inch of water', 'pressure', 249.08891), U('mH₂O', 'metre of water (mmH₂O = m + mH₂O)', 'pressure', 9806.65),
  U('at', 'technical atmosphere', 'pressure', 98066.5), U('Ba', 'barye', 'pressure', 0.1), U('pz', 'pièze', 'pressure', 1000),
  // energy
  U('Wh', 'watt-hour', 'energy', 3600), U('BTU', 'British thermal unit', 'energy', 1055.05585262), U('thm', 'therm (US)', 'energy', 105480400),
  U('ftlbf', 'foot-pound force', 'energy', 1.3558179483314004), U('Ha', 'hartree', 'energy', 4.3597447222071e-18), U('Ry', 'rydberg', 'energy', 2.1798723611035e-18),
  U('toe', 'tonne of oil equivalent', 'energy', 4.1868e10), U('tTNT', 'ton of TNT', 'energy', 4.184e9), U('quad', 'quad (10¹⁵ BTU)', 'energy', 1.05505585262e18),
  // power
  U('hp', 'horsepower (mechanical)', 'power', 745.69987158227022), U('PS', 'metric horsepower', 'power', 735.49875), U('hpE', 'electrical horsepower', 'power', 746),
  U('BTU/h', 'British thermal unit per hour', 'power', 0.29307107017222), U('TR', 'ton of refrigeration', 'power', 3516.8528420667),
  U('cal/s', 'calorie per second', 'power', 4.184), U('erg/s', 'erg per second', 'power', 1e-7), U('ftlbf/s', 'foot-pound force per second', 'power', 1.3558179483314004),
  U('VA', 'volt-ampere', 'power', 1), U('var', 'volt-ampere reactive', 'power', 1),
  // electric charge, potential, capacitance, resistance, conductance
  U('Ah', 'ampere-hour', 'charge', 3600), U('e', 'elementary charge', 'charge', 1.602176634e-19), U('Fr', 'franklin (statcoulomb)', 'charge', stat), U('abC', 'abcoulomb', 'charge', 10),
  U('statV', 'statvolt', 'voltage', 299.792458), U('abV', 'abvolt', 'voltage', 1e-8),
  U('abF', 'abfarad', 'capacitance', 1e9), U('statF', 'statfarad', 'capacitance', 1.112650056e-12),
  U('abΩ', 'abohm', 'resistance', AB), U('statΩ', 'statohm', 'resistance', 8.9875517874e11), U('RK', 'von Klitzing constant', 'resistance', 25812.80745),
  U('mho', 'mho', 'conductance', 1), U('abS', 'abmho', 'conductance', 1e9), U('statS', 'statmho', 'conductance', 1.112650056e-12), U('G₀', 'conductance quantum', 'conductance', 7.748091729e-5),
  // magnetism
  U('Vs', 'volt-second', 'flux', 1), U('line', 'line', 'flux', 1e-8), U('Φ₀', 'magnetic flux quantum', 'flux', 2.067833848e-15),
  U('Wb/m²', 'weber per square metre', 'density', 1), U('gamma', 'gamma', 'density', 1e-9),
  U('abH', 'abhenry', 'inductance', 1e-9), U('statH', 'stathenry', 'inductance', 8.9875517874e11),
  // light
  U('cd·sr', 'candela steradian', 'lumflux', 1), U('fc', 'foot-candle', 'illuminance', 10.763910416709722), U('ph', 'phot', 'illuminance', 1e4), U('nx', 'nox', 'illuminance', 1e-3),
  // radiation and catalysis
  U('Rd', 'rutherford', 'activity', 1e6), U('dpm', 'disintegration per minute', 'activity', 1 / 60), U('dps', 'disintegration per second', 'activity', 1),
  U('rd', 'rad (CGS)', 'dose', 0.01), U('erg/g', 'erg per gram', 'dose', 1e-4), U('J/kg', 'joule per kilogram', 'dose', 1),
  U('U', 'enzyme unit', 'catalytic', 1 / 6e7), U('mol/s', 'mole per second', 'catalytic', 1),
  // volume
  U('gal', 'US gallon', 'volume', 0.003785411784), U('qt', 'US quart', 'volume', 9.46352946e-4), U('pt', 'US pint', 'volume', 4.73176473e-4),
  U('cup', 'US cup', 'volume', 2.365882365e-4), U('floz', 'US fluid ounce', 'volume', 2.95735295625e-5), U('tbsp', 'US tablespoon', 'volume', 1.478676478125e-5),
  U('tsp', 'US teaspoon', 'volume', 4.92892159375e-6), U('impgal', 'imperial gallon', 'volume', 4.54609e-3), U('bbl', 'barrel (oil, 42 US gal)', 'volume', 0.158987294928),
  U('bu', 'US bushel', 'volume', 0.03523907016688), U('cm³', 'cubic centimetre', 'volume', 1e-6), U('ft³', 'cubic foot', 'volume', 0.028316846592),
  U('in³', 'cubic inch', 'volume', 1.6387064e-5), U('yd³', 'cubic yard', 'volume', 0.764554857984), U('acft', 'acre-foot', 'volume', 1233.48183754752),
];
/** Every unit a Quantities module can offer: the core table and the niche units. */
export const ALL_UNITS: UnitDef[] = [...UNITS, ...NICHE_UNITS];
export const UNIT_BY_SYM = new Map(ALL_UNITS.map((u) => [u.sym, u]));

/** The modules of the Quantities section: one per kind of quantity. */
export interface QuantitySpec {
  /** Module type is `qty-<id>`. */
  id: string;
  name: string;
  /** Group of units it holds. Two modules may share one (Frequency and Rotational speed both hold Hz and rpm). */
  group: string;
  units: string[];
  /** What the module starts out as. Mass starts as 1 kg: prefix k on the gram. */
  prefix?: string;
  unit?: string;
  /** What a reader would search for. */
  words: string;
  about: string;
}

export const QUANTITIES: QuantitySpec[] = [
  { id: 'time', name: 'Time', group: 'time', units: ['s', 'min', 'h', 'd', 'a', 'wk', 'fn', 'mo', 'dec', 'cy', 'shake', 'tP'], words: 'duration seconds minutes hours days years interval week fortnight month decade century shake planck', about: 'a span of time' },
  { id: 'length', name: 'Length', group: 'length', units: ['m', 'au', 'pc', 'Å', 'in', 'ft', 'yd', 'mi', 'NM', 'ly', 'ls', 'a₀', 'lP', 'mil', 'ftm', 'rod', 'ch', 'fur', 'lea', 'hh'], words: 'distance metre meter width height depth astronomical parsec angstrom a0 inch foot feet yard mile nautical light-year light-second bohr planck thou fathom rod chain furlong league hand imperial', about: 'a length or distance' },
  { id: 'mass', name: 'Mass', group: 'mass', units: ['g', 't', 'u', 'Da', 'lb', 'oz', 'st', 'carat', 'gr', 'dr', 'ozt', 'dwt', 'slug', 'ton', 'LT', 'me', 'Msun'], prefix: 'k', words: 'weight kilogram gram tonne dalton atomic pound ounce stone carat grain dram troy pennyweight slug ton electron solar imperial', about: 'a mass' },
  { id: 'current', name: 'Electric current', group: 'current', units: ['A', 'Bi', 'statA'], words: 'ampere amp amperage biot abampere statampere gaussian cgs', about: 'an electric current' },
  { id: 'temperature', name: 'Temperature', group: 'temperature', units: ['K', '°C', '°F', '°Ra', '°Ré', '°De', '°N', '°Rø'], words: 'kelvin celsius centigrade fahrenheit rankine reaumur réaumur delisle newton romer rømer degree scale heat cold thermometer', about: 'a temperature' },
  { id: 'substance', name: 'Amount of substance', group: 'substance', units: ['mol', 'lbmol', 'ent'], words: 'mole chemistry pound-mole avogadro atoms molecules entities', about: 'an amount of substance' },
  { id: 'luminous', name: 'Luminous intensity', group: 'luminous', units: ['cd', 'hk', 'cp'], words: 'candela brightness light hefner candlepower', about: 'a luminous intensity' },
  { id: 'angle', name: 'Angle', group: 'angle', units: ['rad', '°', 'arcmin', 'arcsec', 'gon', 'rev'], words: 'radian plane rotation degree arcminute arcsecond gradian gon revolution turn', about: 'a plane angle' },
  { id: 'solid', name: 'Solid angle', group: 'solid', units: ['sr', 'deg²', 'sp'], words: 'steradian cone square degree spat', about: 'a solid angle' },
  { id: 'frequency', name: 'Frequency', group: 'frequency', units: ['Hz', 'rpm', 'bpm', 'rps', 'rad/s', '°/s'], words: 'hertz cycles per second rate oscillation beats heart angular', about: 'a frequency' },
  { id: 'rotation', name: 'Rotational speed', group: 'frequency', units: ['rpm', 'Hz', 'rps', 'rph', 'rad/s', '°/s'], unit: 'rpm', words: 'revolutions per minute spin motor engine turn angular velocity', about: 'a rotational speed' },
  { id: 'force', name: 'Force', group: 'force', units: ['N', 'dyn', 'lbf', 'gf', 'ozf', 'pdl', 'kip', 'sn'], words: 'newton dyne push thrust pound-force kilogram-force gram-force poundal kip sthene', about: 'a force' },
  { id: 'pressure', name: 'Pressure', group: 'pressure', units: ['Pa', 'bar', 'atm', 'Torr', 'mmHg', 'psi', 'psf', 'inHg', 'inH₂O', 'mH₂O', 'at', 'Ba', 'pz'], words: 'pascal bar atmosphere torr mercury barometer stress psi pound per square inch foot water mmH₂O cmH₂O mmH2O cmH2O technical barye pieze', about: 'a pressure' },
  { id: 'energy', name: 'Energy', group: 'energy', units: ['J', 'eV', 'cal', 'erg', 'Wh', 'BTU', 'thm', 'ftlbf', 'Ha', 'Ry', 'toe', 'tTNT', 'quad'], words: 'joule electronvolt calorie erg work heat watt-hour kilowatt-hour kWh kcal btu therm foot-pound hartree rydberg oil tnt', about: 'an amount of energy' },
  { id: 'power', name: 'Power', group: 'power', units: ['W', 'hp', 'PS', 'hpE', 'BTU/h', 'TR', 'cal/s', 'erg/s', 'ftlbf/s', 'VA', 'var'], words: 'watt wattage horsepower metric refrigeration btu per hour volt-ampere reactive kVA kvar', about: 'a power' },
  { id: 'charge', name: 'Electric charge', group: 'charge', units: ['C', 'Ah', 'e', 'Fr', 'abC'], words: 'coulomb ampere-hour mAh battery elementary franklin statcoulomb abcoulomb', about: 'an electric charge' },
  { id: 'voltage', name: 'Voltage', group: 'voltage', units: ['V', 'statV', 'abV'], words: 'volt potential electromotive tension statvolt abvolt', about: 'an electric potential' },
  { id: 'capacitance', name: 'Capacitance', group: 'capacitance', units: ['F', 'statF', 'abF'], words: 'farad capacitor statfarad abfarad', about: 'a capacitance' },
  { id: 'resistance', name: 'Resistance', group: 'resistance', units: ['Ω', 'abΩ', 'statΩ', 'RK'], words: 'ohm resistor impedance abohm statohm von klitzing', about: 'an electric resistance' },
  { id: 'conductance', name: 'Conductance', group: 'conductance', units: ['S', 'mho', 'abS', 'statS', 'G₀'], words: 'siemens mho abmho statmho quantum g0', about: 'an electric conductance' },
  { id: 'flux', name: 'Magnetic flux', group: 'flux', units: ['Wb', 'Mx', 'Vs', 'line', 'Φ₀'], words: 'weber maxwell volt-second line flux quantum phi0', about: 'a magnetic flux' },
  { id: 'density', name: 'Magnetic flux density', group: 'density', units: ['T', 'G', 'Wb/m²', 'gamma'], words: 'tesla gauss magnetic field induction gamma weber per square metre', about: 'a magnetic flux density' },
  { id: 'inductance', name: 'Inductance', group: 'inductance', units: ['H', 'abH', 'statH'], words: 'henry coil inductor abhenry stathenry', about: 'an inductance' },
  { id: 'lumflux', name: 'Luminous flux', group: 'lumflux', units: ['lm', 'cd·sr'], words: 'lumen light output candela steradian', about: 'a luminous flux' },
  { id: 'illuminance', name: 'Illuminance', group: 'illuminance', units: ['lx', 'fc', 'ph', 'nx'], words: 'lux light level foot-candle footcandle phot nox', about: 'an illuminance' },
  { id: 'activity', name: 'Radioactivity', group: 'activity', units: ['Bq', 'Ci', 'Rd', 'dpm', 'dps'], words: 'becquerel curie decay radiation activity rutherford disintegrations', about: 'a radioactivity' },
  { id: 'dose', name: 'Absorbed dose', group: 'dose', units: ['Gy', 'rd', 'erg/g', 'J/kg'], words: 'gray radiation rad joule per kilogram', about: 'an absorbed radiation dose' },
  { id: 'equivalent', name: 'Dose equivalent', group: 'equivalent', units: ['Sv', 'rem'], words: 'sievert rem radiation health', about: 'an equivalent radiation dose' },
  { id: 'catalytic', name: 'Catalytic activity', group: 'catalytic', units: ['kat', 'U', 'mol/s'], words: 'katal enzyme unit mole per second', about: 'a catalytic activity' },
  { id: 'volume', name: 'Volume', group: 'volume', units: ['L', 'gal', 'qt', 'pt', 'cup', 'floz', 'tbsp', 'tsp', 'impgal', 'bbl', 'bu', 'cm³', 'ft³', 'in³', 'yd³', 'acft'], words: 'litre liter capacity gallon quart pint cup fluid ounce tablespoon teaspoon imperial barrel bushel cubic centimetre foot inch yard acre-foot cc', about: 'a volume' },
];

// ---- conversion ------------------------------------------------------------------------------------------------

const POW = (exp: number) => Number(`1e${exp}`);
/** Round away floating-point dust: 12 significant digits are kept. */
export const tidy = (x: number) => (Number.isFinite(x) && x !== 0 ? Number(x.toPrecision(12)) : x === 0 ? 0 : x);

/** The value, in the coherent SI unit of the unit's group, of `amount` written with `prefix` and `unit`. */
export function toBase(amount: number, prefix: string, unit: string): number {
  const u = UNIT_BY_SYM.get(unit);
  if (!u) return NaN;
  return amount * POW(PREFIX_EXP[prefix] ?? 0) * u.factor + (u.offset ?? 0);
}
/** The amount that, written with `prefix` and `unit`, equals `base` in the coherent SI unit. */
export function fromBase(base: number, prefix: string, unit: string): number {
  const u = UNIT_BY_SYM.get(unit);
  if (!u) return NaN;
  return (base - (u.offset ?? 0)) / (POW(PREFIX_EXP[prefix] ?? 0) * u.factor);
}

/** The prefix that puts a value into 1 … 999, using only the steps of 1000 (q r y z a f p n μ m · k M G T P E Z Y R Q). */
export function autoPrefix(valueInUnit: number): string {
  const v = Math.abs(tidy(valueInUnit));
  if (!Number.isFinite(v) || v === 0) return '';
  let e = Math.max(-30, Math.min(30, Math.floor(Math.log10(v) / 3) * 3));
  while (e > -30 && v / POW(e) < 1) e -= 3;
  while (e < 30 && v / POW(e) >= 1000) e += 3;
  return ENG_SYM.get(e) ?? '';
}

/** The text form of an amount: shortest form that reads back to the same 12-digit value. */
export function fmtAmount(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  const t = tidy(x);
  return String(Object.is(t, -0) ? 0 : t);
}
/** `<amount><unit>` with the prefix joined on: 2.5km. */
export const fmtQuantity = (amount: number, prefix: string, unit: string) => `${fmtAmount(amount)}${prefix}${unit}`;

// ---- parsing ---------------------------------------------------------------------------------------------------

/** `amount` and `base` are the doubles (for code that only needs a rough number); `dec` and `baseDec` hold every digit. */
export interface ParsedQuantity { amount: number; dec: Dec; prefix: string; unit: string; group: string; base: number; baseDec: Dec }
export type ParseResult = { ok: true; amount: number; dec: Dec; q?: ParsedQuantity } | { ok: false; error: string };

const NUMBER = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)\s*(.*)$/;
/** Typographic look-alikes: micro sign, ohm sign, angstrom sign, ℃, ℉, the masculine ordinal º used as a degree sign, and the plain-keyboard spellings of the subscripted symbols (H2O, a0, G0, Phi0). */
export const normalizeQuantityText = (s: string) => s.replace(/\u2212/g, '-').replace(/\u00b5/g, 'μ').replace(/\u2126/g, 'Ω').replace(/\u212b/g, 'Å').replace(/\u2103/g, '°C').replace(/\u2109/g, '°F').replace(/\u00ba(?=C|F|Ra|R[ée]|De|N|R[øo])/g, '°').replace(/H2O/g, 'H₂O').replace(/(?:Phi|Φ)0$/, 'Φ₀').replace(/([aG])0$/, '$1₀').normalize('NFC');

/** Every way the text can be read as prefix + unit. Prefixes and units are both case-sensitive. */
export function readUnit(text: string): { prefix: string; unit: UnitDef }[] {
  const out: { prefix: string; unit: UnitDef }[] = [];
  for (const p of ['', ...PREFIXES.map((x) => x.sym)]) {
    if (!text.startsWith(p)) continue;
    const u = UNIT_BY_SYM.get(text.slice(p.length));
    if (u) out.push({ prefix: p, unit: u });
  }
  return out;
}

/**
 * Read `<amount><unit>`. Some spellings fit two readings (cd is the candela or a centiday, au is an astronomical unit or
 * an attodalton): the reading that belongs to `prefer` (the group of the module that is reading) wins, and after that the
 * one without a prefix. Text that is only a number has no unit: it is an amount in whatever unit the reader holds.
 */
export function parseQuantity(input: string, prefer?: string): ParseResult {
  const m = NUMBER.exec(normalizeQuantityText(input).trim());
  if (!m) return { ok: false, error: `“${input.trim().slice(0, 24)}” isn’t a quantity. Write an amount followed by a unit, like 2.5km.` };
  const parsed = parseDec(m[1]);
  if (!parsed.ok) return { ok: false, error: parsed.error };
  const dec = parsed.dec, amount = Number(m[1]);
  const rest = m[2].trim();
  if (rest === '') return { ok: true, amount, dec };
  const cands = readUnit(rest);
  if (!cands.length) return { ok: false, error: `“${rest.slice(0, 16)}” isn’t a known unit.` };
  cands.sort((a, b) => Number(b.unit.group === prefer) - Number(a.unit.group === prefer) || a.prefix.length - b.prefix.length);
  const { prefix, unit } = cands[0];
  return { ok: true, amount, dec, q: { amount, dec, prefix, unit: unit.sym, group: unit.group, base: toBase(amount, prefix, unit.sym), baseDec: toBaseDec(dec, prefix, unit.sym)! } };
}

// ---- exact conversion -----------------------------------------------------------------------------------------------
// The same conversions as above on exact decimals (see exactqty.ts): nothing is rounded to 12 digits or to a double. A size that is a
// finite decimal or a fraction is exact; a size that holds π is worked out to QTY_PRECISION digits.

const scales = new Map<string, Scale>();
/** The exact scale of `prefix` + `unit`, or null for a unit that does not exist. */
export function scaleOf(prefix: string, unit: string): Scale | null {
  const key = `${prefix}\u0000${unit}`;
  let s = scales.get(key);
  if (!s) {
    const u = UNIT_BY_SYM.get(unit);
    if (!u) return null;
    s = unitScale(u.sym, u.factor, PREFIX_EXP[prefix] ?? 0, u.offset);
    scales.set(key, s);
  }
  return s;
}
/** The value, in the coherent SI unit of the unit's group, of `amount` written with `prefix` and `unit`, exactly. Null for an unknown unit. */
export function toBaseDec(amount: Dec, prefix: string, unit: string): Dec | null {
  const s = scaleOf(prefix, unit);
  return s ? toBaseExact(amount, s) : null;
}
/** The amount that, written with `prefix` and `unit`, equals `base` in the coherent SI unit, exactly. Null for an unknown unit. */
export function fromBaseDec(base: Dec, prefix: string, unit: string): Dec | null {
  const s = scaleOf(prefix, unit);
  return s ? fromBaseExact(base, s) : null;
}
/** The prefix that puts a value into 1 … 999, using only the steps of 1000. Decided on every digit of the value. */
export function autoPrefixDec(valueInUnit: Dec): string {
  if (isZero(valueInUnit)) return '';
  const e = Math.max(-30, Math.min(30, Math.floor(leadExp(valueInUnit) / 3) * 3));
  return ENG_SYM.get(e) ?? '';
}
/** Every digit of an amount, as text. */
export const fmtAmountDec = (d: Dec): string => toPlain(d);
/** `<amount><unit>` with the prefix joined on, every digit of the amount kept: 2.5km. */
export const fmtQuantityDec = (amount: Dec, prefix: string, unit: string) => `${fmtAmountDec(amount)}${prefix}${unit}`;
