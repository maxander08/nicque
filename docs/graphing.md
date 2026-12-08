# Graphing system: graph types of the 2D Graph

One Behavior node (`graph2d`), one settings schema, one variable pipeline, one renderer. The graph type decides how the mathematics is read.

```
NES rows ──rowToExpr──▶ exact Expr ──substitute parameters (exact)──▶ builder ──▶ Plot (curves | layers) ──▶ EquationPlot / PlotView
 (editor)               (algebra/)    (resolveBindings: pin > typed > Variables)   (graphing/build.ts)
```

| Stage | File | Responsibility |
|---|---|---|
| Representation | `core/algebra/nes.ts` (`rowToExpr`) | NES rows → exact `Expr` (BigInt rationals, π, e, radicals stay symbols) |
| Types, grouping, reserved names | `core/graphing/modes.ts` | The 12 graph types in 5 categories; which names a type samples (`x,t` · `x,y` · `t` · `theta` · `n,a,b` · dependent/independent variable) |
| Variables | `core/modules/graph2d.ts` (`graphVars`, `bindParams`) | Detect names (`A.analyse`), drop the reserved ones, one `var.<name>` setting + pin each, resolve with `A.resolveBindings`, substitute exactly, report missing / circular |
| Templates | `core/graphing/templates.ts` | Exact relation from parameters, rotation by exact substitution, validation, exact conic classification |
| Evaluation | `core/graphing/compile.ts` | The only exact → double step; structural; angle unit explicit; cached by canonical structure |
| Sampling | `core/graphing/sample.ts` | Marching squares + refinement + pole rejection, region shading, adaptive curve sampling, Dormand–Prince 5(4) / RK4 |
| Builders | `core/graphing/build.ts` | relation, parametric, polar, sequence (exact rationals), ODE; each returns a `Plot` with a `resample(window)` |
| Drawing | `ui/EquationPlot.tsx`, `ui/PlotView.tsx`, `ui/ViewWindows.tsx` | Existing renderer, axes, ticks, zoom/pan, legend; new layers drawn after the curves |

## Graph types

| Category | Type | Reads | Drawn as |
|---|---|---|---|
| Functions | Function | `y = ƒ(x)` (connected Equation, unchanged; or a function written in the node, with parameters) | the existing curve sampler |
| | Relation | equations and `< ≤ > ≥` in `x`, `y` | traced polylines (branches stay apart), shaded rectangles for inequalities, dashed strict boundary |
| Equation templates | Line, Parabola, Circle, Ellipse, Hyperbola, General conic | parameters (`m b · a h k · h k r · h k a b · A…F`, `rot`) | line / unrotated vertical parabola: function sampler; the rest: relation tracer |
| Coordinate modes | Parametric | `x(t)`, `y(t)` | runs in parameter order, no line across a discontinuity |
| | Polar | `r(θ)` | converted once to Cartesian; negative r = opposite point |
| Discrete mathematics | Sequence | `aₙ = ƒ(n)`; `aₙ₊₁ = g(n, a, b)` with initial terms | points / stems / connected, exact terms |
| Differential equations | Differential equation | `y′ = ƒ(x,y)`, `y″ = ƒ(x,y,y′)`, initial values | numerical solution curves, labelled numerical |

The graph type is chosen with a **Category** setting and a **Graph type** setting that lists only that category (the Algebra Engine's Category / Operation convention), so no new control exists. Settings of other types are kept, hidden, and come back when the type does. Every setting has a setting pin; names that need a value get `var.<name>` pins in order of appearance.

## Mathematical decisions

* **Exactness.** Parameters are substituted into the exact expression (`1/3` stays `1/3`); doubles appear only inside `compileExpr` at sampled points. Sequence terms are exact rationals (BigInt) until they pass 4096 bits, then decimals (said in the notes). A conic is classified from exact invariants (Δ = B² − 4AC and the 3×3 determinant); coefficients that are not rational are approximated to 15 digits for the classification only (said in the notes).
* **Angles.** `rad` is the default. In `deg` the expression is *simplified and evaluated in degrees* (`withAngle`), trigonometric arguments are converted once, inverse trigonometric results come back in degrees, and the bounds are written in degrees. Empty upper bound = one full turn in the chosen unit.
* **Relations.** A crossing is found by bisection along a cell edge and kept only if |F| is small there. Poles and jumps (`y = 1/x`, `floor`) are rejected, so no segment bridges them. Undefined cells are skipped. Cells whose corners agree are probed at their centre (thin loops) and saddles are split three levels deep.
* **Curves.** Intervals are halved where the chord is long or the midpoint is off the chord; what is still a long jump after ten halvings is a discontinuity and ends the run. A domain edge (`√t` at 0) is bisected to, so the curve reaches it.
* **ODEs.** Dormand–Prince 5(4) with error control on every component (rtol, atol = 10⁻³·rtol), or RK4 with a fixed number of steps. Integration runs forward and backward from x₀ inside the window. Blow-up (|y| > 10⁸), an undefined derivative, a vanishing step or the step limit stops the curve at that point with a message. The Algebra Engine's closed form (`solveODE`, linear constant-coefficient) is reported next to the numerical curve with the largest difference; it is never drawn in its place.
* **Bounded work.** grid ≤ 400², fill ≤ 160², curve ≤ 20 000 samples and 120 000 points, 5 000 sequence terms, 50 000 ODE steps, ≤ 12 initial conditions. Everything is synchronous and bounded; nothing is unbounded, so there is no worker. Panning and zooming redraw one graph through `resample`, memoised on the window; compiled expressions are cached by canonical structure.

## Tests

`core/graphing/graphing.test.ts` (samplers, builders, templates, ODE accuracy and order of convergence), `core/graphmodes.test.ts` (through the real node and engine: pins, variables, persistence, several nodes), `ui/graphmodes.ui.test.tsx` (drawing, zoom redraw, equal-axes fit). The existing `graphnodes.test.ts`, `graphs.ui.test.tsx` and the i18n audits cover the baseline.

## Known limitations (honest list)

* A connected Equation in **Function** mode cannot carry parameters (the Equation node has none); write the function in the 2D Graph to use parameters. A connected Equation in the other modes replaces the node's own text, but its parameters then have no setting pins unless the node's own text names them.
* Isolated real points of a relation that no cell corner or centre reveals (`x² + y² = 0`) are only found for conics (classified exactly and drawn as a point).
* Implicit curves are traced on a grid: a feature thinner than a third of a cell can be missed; raise *Grid resolution*.
* Second order is the highest ODE order; systems, boundary-value problems, DAEs, stiff problems (the solver reports a vanishing step) and equations not linear in their highest derivative unless solved for it are refused.
* Equal axes fit the full-size window to its frame; the small node face stretches the picture to its box.
* Setting-pin and legend texts in Chinese cover labels, choices and the main messages; long help texts of the new settings fall back to English.
* Not verified in a real browser in this environment (no browser available): layout was verified through the DOM (jsdom) tests and the production build only.
