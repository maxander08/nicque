// The “Performance” setting of the Map, the Globe and the 3D Graph: how much of the machine one view may use. It is a setting like any other, so it also has its own
// setting pin (text: auto, full or light). Its pin sits on the bottom edge, alone: the pins and the size of the module are exactly what they were before it existed.
import type { ParamDef } from '../types';
import { sel } from './kit';

/** The choices of the Performance setting. The light one says “Light mode”, not “Light”: “Light” is the name of the Light Generator module, and the dictionary can
 *  hold one translation per English string (“灯光”). */
export const PERFORMANCE_OPTIONS: [string, string][] = [['auto', 'Auto'], ['full', 'Full detail'], ['light', 'Light mode']];

/** `what` is the module in the sentence of its help: “map”, “globe” or “graph”. */
export const performanceParam = (what: 'map' | 'globe' | 'graph'): ParamDef => ({
  ...sel('quality', 'Performance', 'auto', PERFORMANCE_OPTIONS, what === 'graph'
    ? 'How much work this graph may cost. Auto draws the graph when it is on screen, a little coarser while you turn it, and shares the time of each frame with the other graphs of the program, so a workspace of many 3D graphs stays smooth. Full detail never draws it coarser. Light uses a coarser grid and standard resolution.'
    : `How much work this ${what} may cost. Auto lets only the few ${what}s nearest the middle of the screen move (the pin ${what === 'globe' ? 'pulses and the globe turns' : 'pulses'}) and keeps the rest as still pictures, so a workspace of many ${what}s stays smooth. Full detail lets this one always move. Light draws it at standard resolution and never animates it.`),
  pinSide: 'bottom',
});
