// The Nicque lexicon: the single register of visible product vocabulary that differs from internal identifiers.
//
// Rules
//  • Internal identifiers never change here. `Category` values ('Sensor', 'Nucleus', …), module ids ('plastic', 'projector', …),
//    parameter keys and the signal field names (`value`, `strength`, `time`) are what saved programs, templates and NS1. share
//    codes contain. Renaming them would break files, so only the *visible* names are mapped.
//  • English text is the localisation key (see i18n/index.ts). Every label below must therefore also exist in zh-Hans
//    (src/i18n/hans/lexicon.ts); zh-Hant is generated from zh-Hans.
//  • A retired name stays searchable (legacy aliases) and stays out of the visible interface (RETIRED_TERMS, checked by test).
import { tr } from '../i18n';
import type { Category } from './types';

/** Visible section names. Plural for headings and the docs tree, singular for the tag shown on a module. */
export const CATEGORY_LABEL: Partial<Record<Category, { plural: string; singular: string }>> = {
  Sensor: { plural: 'Inputs', singular: 'Input' },
  Nucleus: { plural: 'Models', singular: 'Model' },
  'Third-Party Nucleus': { plural: 'Connected services', singular: 'Connected service' },
  Behavior: { plural: 'Outputs', singular: 'Output' },
};

/** Visible (translated) section heading for an internal category. */
export const catLabel = (cat: string): string => tr(CATEGORY_LABEL[cat as Category]?.plural ?? cat);
/** Visible (translated) one-word tag for an internal category. */
export const catTag = (cat: string): string => tr(CATEGORY_LABEL[cat as Category]?.singular ?? cat);

export interface Rename {
  /** The previous visible name. Kept as a search alias and as a Gosling alias; never shown. */
  legacy: string[];
  /** The current visible name (must equal `name` of the module). */
  name: string;
  /** Why the name was chosen, checked against what the module really does. */
  basis: string;
}

/** Module id → visible rename. The id, the parameters and the saved data of the module are unchanged. */
export const RENAMED: Record<string, Rename> = {
  plastic: { legacy: ['Plastic Nerve'], name: 'Range Map', basis: 'Maps an input range onto an output range through a curve (linear, ease, smoothstep, clamp).' },
  hyponerve: { legacy: ['Hyponerve'], name: 'Change Filter', basis: 'Passes a value on only when a rule about change matches (changed, rises, falls, crosses a threshold).' },
  hypernerve: { legacy: ['Hypernerve'], name: 'Signal Selector', basis: 'Chooses which of up to three competing inputs wins: by priority, strength, recency or override. “Priority Merge” was rejected: three of its four policies are not about priority.' },
  firing: { legacy: ['Firing Rate Control', 'Rate Control'], name: 'Rate Limiter', basis: 'Caps how often a signal passes: throttle (send the latest later) or drop extras.' },
  nap: { legacy: ['Nap'], name: 'Cooldown', basis: 'After a value passes, ignores input for a set time (refractory mode). Its Suspend mode holds a value while a flag is set, which is a hold more than a cooldown; noted as a residual caveat.' },
  vital: { legacy: ['Vital', 'Vital Indicator'], name: 'Indicator', basis: 'A dot that is filled for true / near 1 and hollow for false / near 0.' },
  projector: { legacy: ['Projector'], name: 'Display', basis: 'The general-purpose display for any value (numbers, text, images, equations, lists, files) with a full-size window. It projects nothing; “Display” is what it does.' },
  by: { legacy: ['Biomark'], name: 'By', basis: 'Name unchanged; only its caption changed from “Biomark” to “Credit”. It is a plain text label, not a signature.' },
};

/** Legacy search aliases per module id. Lower-case; matched by the library search, the docs search and Gosling. */
export const LEGACY_ALIASES: Record<string, string[]> = Object.fromEntries(
  Object.entries(RENAMED).map(([id, r]) => [id, r.legacy.map((s) => s.toLowerCase())]),
);

/** Words that must no longer appear as visible English UI text (comments, ids, aliases and migration notes are exempt). */
export const RETIRED_TERMS = ['Plastic Nerve', 'Hyponerve', 'Hypernerve', 'Firing Rate Control', 'Biomark', 'Third-party nuclei', 'Third-Party Nuclei'] as const;

/** Display name for a module id that existed before a rename, for readers of old documentation. */
export const legacyNameOf = (id: string): string | undefined => RENAMED[id]?.legacy[0];

/** Add the legacy aliases of a module to its search keywords. */
export function withLegacyKeywords<T extends { type: string; keywords?: string }>(m: T): T {
  const a = LEGACY_ALIASES[m.type];
  if (!a) return m;
  const have = ` ${(m.keywords ?? '').toLowerCase()} `;
  const add = a.filter((x) => !have.includes(` ${x} `));
  return add.length ? { ...m, keywords: `${m.keywords ?? ''} ${add.join(' ')}`.trim() } : m;
}
