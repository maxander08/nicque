# NES Algebra Engine

Exact symbolic algebra for NES values. It is used by the **Algebra Engine** module (Engines section, type `engine-algebra`).

## 1. Architecture

| Layer | File (`src/core/algebra/`) | Responsibility |
|---|---|---|
| Exact numbers | `rational.ts` | `Q = n/d` with BigInt; always normalised (lowest terms, positive denominator, `0/1`); ÷0 throws; no `Number` anywhere |
| Value model | `expr.ts` | The canonical `Expr` tree: `num · sym · const(π, e, i) · add · mul · pow · fn · deriv · rel · list · set`. Simplification (like terms, powers, radicals, exact special angles), expansion, structural substitution, d/dx, polynomial coefficients, zero test |
| Text | `parse.ts`, `print.ts` | Text in and out. Text is only an interchange format: settings that arrive as text, and the Text output |
| NES | `nes.ts` | NES rows ⇄ `Expr` (fractions, powers, roots, functions, variable references, y′ …). Signal values (number, exact decimal with repeating tail, NES object, text) are read exactly |
| Polynomials | `poly.ts` | Polynomials over ℚ: division, gcd/lcm, square-free decomposition, rational roots, factoring over ℚ (Kronecker), Sturm real-root isolation, Miller–Rabin |
| Approximation | `numeric.ts` | BigInt fixed point to any precision (π, exp, ln, sin/cos, atan; real and complex) and Durand–Kerner complex roots. Used only when a decimal is asked for, and to decide signs of exact constants |
| Solving | `solve.ts` | Equations, inequalities, linear and nonlinear systems, linear ODEs |
| Rewriting | `trig.ts` | Trigonometric expand, collect and convert; real and imaginary parts, conjugate, argument, magnitude |
| Operations | `ops.ts` | The operation table (`OPS`: id, category, label, and the settings each operation reads) and `runOp` |
| Module | `modules/algebra.ts`, `ui/AlgebraFace.tsx` | Settings and pins are generated from `OPS`. The face shows the result as NES |

**Exactness rule.** Every operation is exact on exact input. Decimals appear only from *Convert to decimal*, *Numerical solve*, or the *Numerical* solving mode. Those results are flagged (`≈` on the face) and their digits are computed to the chosen precision, then rounded once.

**Required example.** Evaluate `3/4 + x` with `5` on the `x` pin. The result is `Expr {k:'num', q:{n:23n, d:4n}}`, written as the NES fraction node `{t:'frac', s:{n:[23], d:[4]}}`. The Value output is the exact decimal 5.75.

## 2. API (`src/core/algebra/index.ts`)

`parse`, `parseList`, `parseNames` · `rowToExpr`, `exprToRows`, `valueToExpr` · `simplify`, `expand`, `substitute`, `freeSyms`, `isZeroExpr` · `show` · `approxC`, `decimalText` · `OPS`, `CATEGORIES`, `opsOf`, `runOp(id, input) → { lines, notes, value, bool, exact }` · `AlgebraError` (`code`: `invalid` · `unsupported` · `undefined` · `limit`).

## 3. Operations and coverage

| Category | Operation | Coverage | Not covered (says so instead of guessing) |
|---|---|---|---|
| Evaluate | Evaluate | Exact rationals, radicals (√8 = 2√2, √2·√3 = √6), i, special angles (multiples of π/12, or 15° in degrees), ln/exp/log identities | — |
| Equations | Solve, Zeros | Polynomials with rational coefficients: rational roots, quadratic surds, binomials (∛2), complex roots (Complex domain). Rational equations (denominator roots dropped). One radical (squared, then checked). Exponentials, logarithms, sin/cos/tan (general solution with integer n). A single kernel (e^(2x) − 3e^x + 2 = 0). Symbolic linear/quadratic (a·x + b = 0, with “Assuming a ≠ 0”) | Irreducible factors of degree ≥ 3 that are not binomials: named as unsolved (exact mode) or approximated (Numerical mode). Symbolic polynomials of degree ≥ 3. Several different kernels |
| | Numerical solve | Real roots: Sturm isolation for polynomials (all of them, exact bracketing); sign-change search in [Search from, Search to] for other equations | Roots where the curve only touches zero (non-polynomial equations) |
| | Complex solve / zeros | As Solve, over ℂ; Numerical mode uses Durand–Kerner | — |
| | Solve system | Linear: exact Gauss–Jordan (unique / inconsistent / infinitely many with free variables). Nonlinear: elimination by substitution through linear or one-variable equations, every solution checked | Systems that do not reduce this way |
| | Solve linear system | Exact elimination; refuses nonlinear input | — |
| | Solve with constraints | Solve, keeping solutions that meet the constraints; intervals are intersected for inequalities | Constraints on general (integer-n) solutions: listed in Numerical mode instead |
| | Inequalities (in Solve) | Polynomial and rational, real: unions of intervals with strict/non-strict ends, denominator roots excluded | Non-polynomial inequalities |
| | Solve differential equation | Linear, constant rational coefficients, any order. Characteristic roots: rational, quadratic (real or complex), repeated. Right-hand side Σ polynomial·e^(kx) (exponential shift). Initial conditions y⁽ᵏ⁾(x₀) = v | Nonlinear ODEs, variable coefficients, sin/cos forcing, characteristic factors of degree ≥ 3 without exact roots |
| Manipulation | Expand, Common denominator, Numerator, Denominator, Extract part | Exact; gcd cancelled for one-variable polynomials | — |
| | Factor | One variable: complete over ℚ (bounded Kronecker search, reported if hit); Real/Complex split quadratics with radicals / i. Several variables: common numerical and monomial factors | Full multivariate factorisation |
| | Proper fraction | Rational → whole + proper part (5 + 3/4, held unsimplified); polynomial fraction → quotient + remainder/divisor | — |
| Polynomials | Quotient, Remainder | P = Q·D + R exactly; zero divisor is an error | Symbolic coefficients |
| | Roots | Repeated by multiplicity | as Solve |
| | Coefficients | **Highest power first** (3x³ − x + 5 → 3, 0, −1, 5); symbolic coefficients allowed | — |
| | Degree | Zero polynomial: −∞ (noted); non-polynomial: error | — |
| | GCD, LCM | Normalised to whole coprime coefficients with a positive leading coefficient | Symbolic coefficients |
| | Partial fraction expansion | Any denominator that factors over ℚ: linear and irreducible factors, repeated (coefficients by exact linear solve) | Irreducible factors left unsplit by the bounded search |
| Complex | Real, Imaginary, Conjugate, Argument, Magnitude | Exact (variables taken as real). Argument principal value in (−π, π], exact at special angles, in the chosen unit | Parts of non-integer powers of complex bases |
| Trigonometry | Expand, Collect, Convert to sin/cos, sin, cos, tan | Sum and multiple angles; product-to-sum; Pythagorean conversion of even powers (odd powers left, noted); tan where cos ≠ 0 (noted) | — |
| Number tools | GCD, LCM, Remainder, Factorial, Is prime, Round, Floor, Ceiling | Exact integers/rationals. Remainder = a − b·trunc(a/b). Factorial ≤ 5000. Primality proved below 3.3·10²⁴ (probable above, noted). Round: half away from zero | — |
| Conversions | Convert to decimal, degrees, radians | Any precision 1–1000 digits; exact π/180 conversions | — |

Random numbers are not part of this engine (they belong to the Probability modules).

## 4. Setting pins

The engine uses the existing setting-pin mechanism unchanged. Each parameter is a setting with its own `p:<key>` pin.
- `algebraParams(p)` (`dynamicParams`) marks the settings the selected operation doesn't read as `hidden`, like the Calculus Engine's modes. They keep their values but have no inspector row and no pin. Switching operation never erases a value.
- **Settings:** Category, Operation, Expression (NES, one per line; pin type `nes`), Second expression (NES), Variable / Unknowns, Function, Solving mode, Domain, Factor over, Angle unit, Precision, Search from / to, Constraints, Initial conditions, Part, Decimal places.
- **Input variables** is a setting without a pin (`pin: false`, because it changes the pin set). It creates one input pin per name (`v1 …`, type `any`). These are data inputs, not settings.
- A value on an input pin replaces that variable structurally, never by text replacement: binding `x` leaves `x_1` and `xy` alone. The unknown being solved for is never replaced.
- Variables referenced in the NES editor (Global variables) are resolved the same way, and the module re-runs when they change.

## 5. Files

New: `src/core/algebra/*` (11 files), `src/core/modules/algebra.ts`, `src/ui/AlgebraFace.tsx`, `src/ui/algebra.css`, `src/i18n/hans/algebra.ts`.

Edited by the installer:
- `src/core/registry.ts`: import plus `algebraEngine` in `MODULES`.
- `src/ui/NodeView.tsx`: import plus a `case 'engine-algebra'` face.
- `src/i18n/zh-Hans.ts` and `zh-Hant.ts`: merge only missing keys.

## 6. Verification status

- **Done here:** the engine core (the `src/core/algebra` files, byte for byte) was executed in a sandbox. 33 regression cases over every operation family passed, plus edge cases (÷0, 0⁰, tan(π/2), zero divisor, huge powers and expansions, inconsistent and underdetermined systems, invalid input) and timing.
- **Not done here:** `npm run typecheck`, `npm test`, `npm run build`, and browser previews. The module, face and i18n files depend on the repo and could not be compiled here. Run these locally.
- **Expected stale test:** `src/core/engines.test.ts` asserts the Engines category is exactly `['engine-calculus', 'engine-linalg']`. With the new module it becomes `[…, 'engine-algebra']`. Update that assertion deliberately; it is not changed by this patch.
- **Tests to add** (see the request's §10):
  - Evaluate 3/4 + x with x = 5 through a real `connect()`, asserting `outputs.nes.v.nes[0][0].t === 'frac'` and the Value is 5.75.
  - The operation battery from this document.
  - Setting-pin visibility per operation.
  - Persistence of params across save and reload.

## 7. Face and library card (layout)

- **Size.** The module is a `square` module (the library card is the same 144 × 132 preview as the Calculus and Linear Algebra cards) whose node is `ALGEBRA_DIM` wide: the Engines' `ENGINE_W`, as tall as the header, one statement and a note line need, grown for its setting pins like every module. Nothing about the pins, settings or their persistence changed; node sizes are derived, not stored, so saved workspaces simply take the new size.
- **Header.** The operation (“Evaluate”, “Solve” …, with ≈ for a decimal result) is drawn in the `.meter-num` slot at the upper right of the node title, the slot the Linear Algebra Engine uses for “det”. It is the same style and cannot push the title out (`.alg-node`).
- **Face.** `AlgebraFace` is built on `EngineFace` and `LaLines`: the expression and its result are one NES statement (`3/4 + 5 = 23/4`), the result in the shared `--eng-result` colour. `=` is used when the result equals the expression, `→` when the expression uses an input variable (a value may have replaced it), `≈` for decimals. Solution sets, systems and several results are stacked instead (expression lines, then results, one size via `fitLines`). Exact fractions stay NES fractions throughout.
- **Library preview.** A static symbolic placeholder (`x² − 5x + 6 = 0` over `x = 2, 3`, `ALG_PLACEHOLDER_*` in `NodeView.tsx`), typeset by NES like the Linear Algebra preview. It is never read by the module.
