// Simplified Chinese (zh-Hans). English text is the key; see index.ts. Traditional Chinese is generated from this file.
import { content } from './hans/content';
import { docs } from './hans/docs';
import { extra } from './hans/extra';
import { nodes } from './hans/nodes';
import { ui } from './hans/ui';
import { faces } from './hans/faces';
import { docsUi } from './hans/docsui';
import { files } from './hans/files';
import { actors } from './hans/actors';
import { numfmt } from './hans/numfmt';
import { exact } from './hans/exact';
import { time } from './hans/time';
import { pinnames } from './hans/pinnames';
import { newModules } from './hans/newmodules';
import { geo } from './hans/geo';
import { color } from './hans/color';
import { engines } from './hans/engines';
import { logic } from './hans/logic';
import { limitless } from './hans/limitless';
import { strmods } from './hans/strmods';
import { thirdparty } from './hans/thirdparty';
import { spec } from './hans/spec';
import { combined } from './hans/combined';
import { units } from './hans/units';
import { nes } from './hans/nes';
import { vectors } from './hans/vectors';
import { graphsHans } from './hans/graphs';
import { rangesHans } from './hans/ranges';
import { nms } from './hans/nms';

const base: Record<string, string> = { ...nms, ...rangesHans, ...graphsHans, ...vectors, ...nes, ...spec, ...combined, ...thirdparty, ...strmods, ...limitless, ...engines, ...logic, ...color, ...geo, ...newModules, ...actors, ...time, ...pinnames, ...numfmt, ...exact, ...files, ...nodes, ...content, ...docs, ...extra, ...ui, ...faces, ...docsUi };

/** The names of the niche units of the Quantities modules that no other dictionary has: units the Unit Converter already names keep their wording. */
export const unitKeysAdded: Set<string> = new Set(Object.keys(units).filter((k) => !(k in base)));

export const zhHans: Record<string, string> = { ...base, ...Object.fromEntries([...unitKeysAdded].map((k) => [k, units[k]])) };

// Added by hand: the Algebra Engine. Only keys that are not there yet, so no existing wording changes.
import { algebraHans } from './hans/algebra';
for (const [k, v] of Object.entries(algebraHans)) if (!(k in zhHans)) zhHans[k] = v;

// The Equation's variables. Only keys that are not there yet, so no existing wording changes.
import { equationVarsHans } from './hans/equationvars';
for (const [k, v] of Object.entries(equationVarsHans)) if (!(k in zhHans)) zhHans[k] = v;

// File viewers. Only keys that are not there yet, so no existing wording changes.
import { viewers as viewersHans } from './hans/viewers';
for (const [k, v] of Object.entries(viewersHans)) if (!(k in zhHans)) zhHans[k] = v;

// Visible product vocabulary (src/core/lexicon.ts). Only keys that are not there yet, so no existing wording changes.
import { lexiconHans } from './hans/lexicon';
for (const [k, v] of Object.entries(lexiconHans)) if (!(k in zhHans)) zhHans[k] = v;
