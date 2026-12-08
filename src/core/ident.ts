// The ONE identifier grammar and the ONE multiplication rule every expression reader in Nicque shares
// (the Equation node, the graph nodes, the Calculus / Algebra / Linear Algebra engines and the NES text reader).
//
//   identifier   a letter or “_”, then letters, digits and “_”  →  x, y, ax, velocity, theta, myVariable, x1, x_1
//                A name is read whole: “ax” is ONE variable, never a·x, and x is never found inside ax or x1.
//   multiplication  is always written: a*x, a × x, a·x, x*(x+1), (x+1)*(x-1).
//                The single deliberately retained shorthand is the numeric coefficient: a number written directly in
//                front of a name, a function or a bracket (2x, 3sin(x), 2(x+1), 2pi) is that number times it.
//                Nothing else is inferred: “a b”, “x(x+1)”, “(x+1)(x-1)” and “xy” are never silently read as products.
//
// Reserved words (the constants and the registered functions of the reader that uses them) are recognised by that
// reader; everything else that is a well-formed identifier is a variable, which stays symbolic until it has a value.

/** The source of one identifier (no anchors), for readers that scan a string. */
export const IDENT_SOURCE = '[\\p{L}_][\\p{L}\\p{Nd}_]*';
const IDENT_FULL = new RegExp(`^${IDENT_SOURCE}$`, 'u');
/** Anchored at the start of a string: the identifier that begins there. */
export const IDENT_AT = new RegExp(`^${IDENT_SOURCE}`, 'u');

/** True for a well-formed identifier (the grammar above). */
export const isIdentifier = (s: string): boolean => IDENT_FULL.test(s);

/** The diagnostic for two operands that touch with no operator between them. */
export function missingMultiply(left: string, right: string): string {
  return `Write the multiplication: “${left} * ${right}”. Names that touch are one name (ax is one variable, not a·x), and only a number may stand directly in front of a name, function or bracket (2x, 3sin(x)).`;
}

/** A function name used where a variable or a bracket product was meant, or a call to something that is not a function. */
export function notAFunction(name: string, known: string): string {
  return `“${name}” is not a function I know. Functions: ${known}. To multiply a variable by a bracket, write the * (for example a * (x + 1)).`;
}

/** A name with no value, to say it is a variable that is simply unresolved (not a mistake in the expression). */
export function unresolvedName(names: readonly string[]): string {
  const list = names.map((n) => `“${n}”`).join(', ');
  return names.length === 1
    ? `${list} has no value yet, so it stays a symbol. Give it a value with a Variables node, a variable reference or a parameter.`
    : `${list} have no value yet, so they stay symbols. Give them values with a Variables node, variable references or parameters.`;
}

interface NameNode { t: string; v?: string; a?: Record<string, string | number> }
const plainId = (n: NameNode | undefined): n is NameNode => !!n && n.t === 'id' && !n.a?.ref && !n.a?.u;
const digits = (n: NameNode | undefined): boolean => !!n && n.t === 'num' && /^\d+$/.test(n.v ?? '');

/**
 * The editor stores typed letters one node at a time (a, x), so a name is the run of plain identifier nodes (and the digits
 * after the first letter) that touch. Returns how many nodes make up the name that starts at `i` (0 when none does).
 * A reference to a variable (a.ref) and a unit are names of their own and never join a run.
 */
export function nameRunLength(row: readonly NameNode[], i: number): number {
  if (!plainId(row[i])) return 0;
  let n = 1;
  while (plainId(row[i + n]) || digits(row[i + n])) n++;
  return n;
}
