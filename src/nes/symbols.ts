// NES — the extended symbol set: relations, arrows, logic and set symbols, and the usual marks that the first keyboard did not have.
//
// One table drives everything that has to agree about a symbol: how it is spaced (typeset.ts), how it is read from and written to
// plain text and LaTeX (convert.ts) and where it sits on the keyboard (NesUI.tsx). Every one of these is an `op` atom (or, for the number
// sets, an `id`): the structure of NES did not change, so saved expressions are unaffected and a build that does not know a symbol still
// keeps it. They are typeset from the Mono font where it has the glyph (↑ ↓ ′ ″ °) and drawn from geometry otherwise (typeset.ts, `geo`).
//
// What they mean for evaluation: nothing. They are drawn, exported and kept, but the expression evaluators do not compute them (they
// report “drawn but not computed”, as they already do for ∈ or ⊂).

export type SymClass = 'rel' | 'bin' | 'mark';
export interface Sym {
  ch: string;
  /** Spacing: `rel` has the room of “=” on both sides, `bin` that of “+”, `mark` none (a prefix, a suffix or a stand-alone sign). */
  cls: SymClass;
  /** The LaTeX command (with its trailing space where one is needed). */
  tex: string;
  /** Name of the key, in English; translated through tr(). */
  name: string;
}
const s = (ch: string, cls: SymClass, tex: string, name: string): Sym => ({ ch, cls, tex, name });

export const SYM_RELATIONS: Sym[] = [
  s('≡', 'rel', '\\equiv ', 'Identical to'), s('≅', 'rel', '\\cong ', 'Congruent to'), s('∼', 'rel', '\\sim ', 'Similar to'), s('∝', 'rel', '\\propto ', 'Proportional to'),
  s('≪', 'rel', '\\ll ', 'Much less than'), s('≫', 'rel', '\\gg ', 'Much greater than'),
  s('⊃', 'rel', '\\supset ', 'Superset of'), s('⊇', 'rel', '\\supseteq ', 'Superset of or equal to'), s('⊄', 'rel', '\\not\\subset ', 'Not a subset of'), s('∋', 'rel', '\\ni ', 'Contains as a member'),
];
export const SYM_ARROWS: Sym[] = [
  s('→', 'rel', '\\to ', 'Arrow right'), s('←', 'rel', '\\leftarrow ', 'Arrow left'), s('↑', 'rel', '\\uparrow ', 'Arrow up'),
  s('↓', 'rel', '\\downarrow ', 'Arrow down'), s('↔', 'rel', '\\leftrightarrow ', 'Arrow both ways'), s('↦', 'rel', '\\mapsto ', 'Maps to'),
  s('⇒', 'rel', '\\Rightarrow ', 'Implies'), s('⇐', 'rel', '\\Leftarrow ', 'Is implied by'), s('⇔', 'rel', '\\Leftrightarrow ', 'If and only if'),
];
export const SYM_LOGIC: Sym[] = [
  s('∧', 'bin', '\\land ', 'Logical and'), s('∨', 'bin', '\\lor ', 'Logical or'), s('¬', 'mark', '\\neg ', 'Logical not'), s('⊕', 'bin', '\\oplus ', 'Direct sum'), s('⊗', 'bin', '\\otimes ', 'Tensor product'),
  s('∀', 'mark', '\\forall ', 'For all'), s('∃', 'mark', '\\exists ', 'There exists'), s('∄', 'mark', '\\nexists ', 'There does not exist'), s('∅', 'mark', '\\emptyset ', 'Empty set'), s('∖', 'bin', '\\setminus ', 'Set difference'),
  s('⊤', 'mark', '\\top ', 'Logical true'), s('⊥', 'rel', '\\perp ', 'Perpendicular, or false'), s('⊢', 'rel', '\\vdash ', 'Proves'), s('∴', 'rel', '\\therefore ', 'Therefore'), s('∵', 'rel', '\\because ', 'Because'),
];
export const SYM_MARKS: Sym[] = [
  s('∇', 'mark', '\\nabla ', 'Nabla'), s('′', 'mark', "'", 'Prime'), s('″', 'mark', "''", 'Double prime'), s('°', 'mark', '^\\circ ', 'Degree sign'), s('∠', 'mark', '\\angle ', 'Angle sign'),
  s('∥', 'rel', '\\parallel ', 'Parallel to'), s('∘', 'bin', '\\circ ', 'Composition'), s('∣', 'rel', '\\mid ', 'Divides'), s('⋯', 'mark', '\\cdots ', 'Midline ellipsis'), s('∗', 'bin', '\\ast ', 'Asterisk operator'),
];
/** The number sets: letters (identifiers) drawn double-struck from the Mono letter. */
export const SYM_SETS: { ch: string; base: string; tex: string; name: string }[] = [
  { ch: 'ℕ', base: 'N', tex: '\\mathbb{N}', name: 'Natural numbers' }, { ch: 'ℤ', base: 'Z', tex: '\\mathbb{Z}', name: 'Integers' }, { ch: 'ℚ', base: 'Q', tex: '\\mathbb{Q}', name: 'Rational numbers' },
  { ch: 'ℝ', base: 'R', tex: '\\mathbb{R}', name: 'Real numbers' }, { ch: 'ℂ', base: 'C', tex: '\\mathbb{C}', name: 'Complex numbers' },
];

/** Every operator symbol added here. */
export const SYM_OPS: Sym[] = [...SYM_RELATIONS, ...SYM_ARROWS, ...SYM_LOGIC, ...SYM_MARKS];
const bySym = new Map(SYM_OPS.map((x) => [x.ch, x]));
export const symOf = (ch: string | undefined): Sym | undefined => (ch ? bySym.get(ch) : undefined);

/** Spacing classes for the typesetter. */
export const SYM_REL = new Set(SYM_OPS.filter((x) => x.cls === 'rel').map((x) => x.ch));
export const SYM_BIN = new Set(SYM_OPS.filter((x) => x.cls === 'bin').map((x) => x.ch));
/** Characters the plain-text reader accepts as operators. */
export const SYM_CHARS = SYM_OPS.map((x) => x.ch).join('');
/** LaTeX, both ways (the command without its backslash, to the symbol). */
export const SYM_TEX: Record<string, string> = Object.fromEntries(SYM_OPS.map((x) => [x.ch, x.tex]));
export const SYM_TEX_BACK: Record<string, string> = Object.fromEntries(SYM_OPS.filter((x) => /^\\[A-Za-z]+ $/.test(x.tex) && x.ch !== '⋯').map((x) => [x.tex.slice(1).trim(), x.ch]));
export const SET_TEX: Record<string, string> = Object.fromEntries(SYM_SETS.map((x) => [x.ch, x.tex]));
