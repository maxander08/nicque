# Nicque design system

How the interface is laid out, coloured and sized, and which file owns what. Read this before adding a style.

## 1. Layers (load order = `src/main.tsx`)

| # | File | Owns | Never touches |
|---|------|------|---------------|
| 1 | `ui/tokens.css` | Every token: shell (`--s-*`, `--ctl*`, `--gap-*`, `--fs-*`), view stages (`--stage-*`), node world (`--n-*`) | Fonts |
| 2 | `index.css` | Legacy base: canvas, wires, pins, node faces (literal values, superseded by layer 6 where tokens exist) | — |
| – | component CSS (`logic.css`, `thirdparty.css`, `filestages.css`†, `mediaplayer.css`†, `varassist.css`†, `nes/nes.css`, `gosling.css`, `docs.css`) | Their own namespaced component († now on shell tokens) | Other components |
| 3 | `ui/shell.css` | Second-generation shell skin (`--hair`, `--ink`, `--r-*`), Projector window structure | Node selectors |
| 4 | `ui/gui.css` | Current skin: colour, surface, the 2px radius, focus (`--k-*`) | Nodes, canvas, pins, fonts |
| 5 | `ui/system.css` | Shell geometry from the shell tokens | Nodes, pins, fonts |
| 6 | `ui/nodes.css` **(new)** | Node-face geometry, radii, rhythm and type roles from `--n-*` | Pins, wires, canvas, node outer sizes, hover/selection filters, hero values |
| 7 | `ui/views.css` **(new)** | Window stages, floating stage controls, legends, shell leftovers | Nodes, pins, fonts |
| 8 | `ui/typography.css` | Every font stack (Chinese = Noto Sans SC / TC only) | Geometry |

Rule: a later layer restates a selector at the **same specificity**, so nothing needs `!important`. Colour lives in gui.css (shell) or with the node family (`--c`, `--f`). Geometry lives in system.css (shell), nodes.css (nodes) and views.css (stages).

## 2. Two token worlds

**Shell (S = 4px).** Raised for touch (`pointer: coarse`), stepped down at ≤ 520px. See the header of `tokens.css` for the spacing scale, relationship rules and settings-control anatomy. These rules were already in place and covered by `layout.contract.test.ts`. This pass doesn't change them.

**Node world (`--n-*`, fixed px).** Nodes live inside the zoomed canvas, their outer size comes from `SIZES` and their pins from the registry. A media query or touch override must never change these tokens.

| Role | Token | Value |
|---|---|---|
| Outline / corner | `--n-border-w` / `--n-r` | 1.5 / 10 |
| Inner surface corner → frame inside it | `--n-r-in` → `--n-r-fine` | 6 → 4 |
| In-face button (expand, steppers) | `--n-chrome-w/h`, `--n-r-pill` | 24 × 18, 9 |
| Content edge (title and body, left and right) | `--n-pad-x` | 12 |
| Title row | `--n-title-top/h/gap` | 9 / 16 / 7 |
| Body top / bottom | `--n-body-top` / `--n-pad-b` | 32 / 12 |
| Ring faces (File, found song/video) | `--n-ring-inset/w/mix/pad/gap` | 12 (= `--n-pad-x`) / 1.5 / 35% / 8 / 8 |
| Stack inside a face | `--n-stack-tight` / `--n-stack` / `--n-stack-media` | 1 / 2 / 4 |
| Type roles | `fine 9 · meta 9.5 · caps 10 · caption 10.5 · row 11 · title 11.5 · body 12` | |

Hero values (`.big`, `.qty-val`, `.tk-time`, `.clock-time`, `.lg-big`, `.ac-route`) keep their sizes on purpose. TS picks their size tier from a character count tuned for each node's width (`n2`, `n3`). Only change them with a visual check of every tier.

**View stages (`--stage-*`).** Any window surface that holds a picture, plot, page, player or number uses one frame: `1px var(--stage-rule)` and `var(--stage-r)` (the GUI's 2px). Pictures, plots and video sit on black (`--stage-bg`). Audio and text surfaces use the paper colour `--k-0`.

## 3. Audit: findings → rule → fix

| # | Finding (evidence in source) | Rule | Fixed in |
|---|---|---|---|
| A1 | Node title right inset 10px vs body 12px; File title 14px vs 12px elsewhere (`index.css` `.node-title`, `.node.f-file .node-title`) | One content edge `--n-pad-x` | nodes.css (CHANGE 1, 2) |
| A2 | Inner radii 4/6/8 in no order (`.sw` 8, `.file-face` 8, `.tp-face.ready` 8, `.ff-badge` 6 inside a 6/8 ring) | Nested radius: 10 → 6 → 4 | nodes.css (CHANGE 3) |
| A3 | Ring inset `10px` and `top: 32px` written out twice (File node, found song) | `--n-ring-inset`, `--n-body-top` | nodes.css |
| A4 | Projector face gap 3px with a `- 3px` correction, File face gap 4px with `- 4px` | `calc(--n-ring-gap − --n-stack-media)` everywhere | nodes.css (CHANGE 4) |
| A5 | 13 node text sizes from 8.5px to 12px used for the same roles | 7 named roles | nodes.css (CHANGE 5, 6) |
| A6 | Text node starts 6px below the title, Projector text 4px | `--n-text-top` | nodes.css (CHANGE 7) |
| A7 | Window stages: corners 10/12/14px, borders 1/1.5px in `--hair2`, `--line2`, teal `--acc` next to the 2px hairline frames of `.pw-pre`, `.mp.video` | One stage frame | views.css |
| A8 | `.pw-img canvas` inset 10px while `.pw-img` padding is 8px (`system.css`), so a canvas picture and an `<img>` picture sat at different insets | Inset = `--stage-pad` | views.css |
| A9 | Map zoom buttons 30px, 6px corners, translucent; graph zoom buttons 28px (`--ctl`), 2px, GUI skin | One floating stage control | views.css |
| A10 | Graph legend `margin-top: 12px` inside `.pw-col` (gap 12px), so the gap was 24px | Column gap owns it | views.css |
| A11 | `font-weight: 600` in the shell (`.pw-name`, `.pw-table th`, `.fs-h`, `.eng-h`, `.va-name`); the shell's weights are 400/500 | 400/500 only | views.css, varassist.css |
| A12 | Calculus analysis rows sat 0px under the helper text, with legacy colours (`--dim`, `--line2`) | Helper → content = `--gap-desc` | views.css |
| A13 | Variable autocomplete: 30px rows, 6px corners, accent-tint selection, 13px text; the field's pop-up list uses `--menu-row`, 2px, `--k-3`, `--fs-input` | One attached-list anatomy | varassist.css |
| A14 | `.va-name` used `font-family: var(--mono, ui-monospace, monospace)`. `--mono` is undefined, so Chinese variable names fell back to a system font, breaking the Chinese typeface policy | `var(--code)` | varassist.css |
| A15 | Spreadsheet, slides, reader and archive views: GUI colours but hard-coded spacing (5/6/7/10px cells, 12.5px tables, 200px rail) | Shell scale, `--field-h` search box | filestages.css (rewritten) |
| A16 | Media player bar: 48/32/10px literals; play and other buttons stayed 32px on touch screens; the hide animation moved 6px even with Reduce Motion | `--s-12` band, `--ctl-lg` buttons (44 on touch), `--shift` | mediaplayer.css (rewritten) |
| A17 | Equation editor: two unrelated error reds (`#e5484d`, `#ff8a8a`); 11/12px literals in the Linear Algebra panel | `--k-err`, `--fs-xs`/`--fs-sm` | views.css |
| A18 | Gosling voice-settings fields 32px tall with 9px inset while every other field is `--field-h` with `--pad-field-x` | One field anatomy | views.css |
| A19 | Docs viewer diagram, pin map and pin chips still used shell.css's 6/4px corners inside a 2px-corner window | `--k-r` | views.css |
| A21 | Ring faces sat 10px from the node outline (File drop area, found song/video) while Switch, colour swatch, pad and map sat 12px; Connected-service bodies started at 34px instead of 32px | One inset for every surface inside a node: `--n-ring-inset` = `--n-pad-x`; brand bodies use `--n-body-top` | tokens.css, nodes.css (CHANGE 8) |
| A20 | Calculus Engine “+N” overflow (10px) and Logic “+N more” (10px) were separate literals; projected math stack 4px | Caps role; `--n-stack-media` | nodes.css |

## 4. Coverage checklist

Status: **✓** standardized in this pass · **=** already conformant (earlier work, under test) · **E** documented exception · **…** not yet audited.

| Category | Status | Notes |
|---|---|---|
| Shell tokens, toolbar, menus, status bar, toasts | = | system.css + `layout.contract.test.ts` |
| Inspector fields, sliders, steppers, checkboxes, segmented, pop-up button | = | controls.css + system.css |
| Calculus analysis in the inspector | ✓ | A12 |
| Variable autocomplete | ✓ | A13, A14 |
| Dialogs, Share, Settings, language picker | = | |
| Node frame, title row, body edges | ✓ | A1, A3 |
| Node radii | ✓ | A2 |
| Node type roles (sensors, timekeeping, quantities, logic, actors, files, projector, third-party, workspace) | ✓ | A5 |
| Node hero values | E | TS-tuned tiers (§2) |
| Pins, pin labels, wires, hit areas | E | Untouched by design |
| Hover / selection / drop filters | E | Untouched (cascade order with `.node.preview`) |
| In-face buttons (expand, steppers) | ✓ | Tokens only, same values; touch overrides in logic.css still win |
| File nodes (empty, full, missing, drop-over) | ✓ | A2–A5 |
| Projector face (image, number, plot, NES, text, music, video, file) | ✓ | A4, A5 |
| Projector window stages (image, plot, PDF/HTML, video, audio, number, empty) | ✓ | A7, A8 |
| Full-size graph (2D, 3D, vectors, series, history) and legend | ✓ | A7, A9, A10 |
| Map / Globe window | ✓ | A7, A9 |
| Compound viewer (`.viewer`) | ✓ | A7 |
| Music / video stage, embeds | ✓ / E | `.vs-frame` framed; provider embeds keep their own corners |
| Spreadsheet / slides / reader / archive stages (filestages.css) | ✓ | A15. Slide and document page typography stays content |
| Media player (mediaplayer.css) | ✓ | A16 |
| Font stage, hex view | ✓ | `.fs-*` already on shell tokens in system.css; `.fs-h` fixed (A11) |
| Linear Algebra face, Engine face | = / ✓ | Faces already share `--eng-*` tokens in nes.css (under test); `+N` mapped (A20). Equation sizes stay in TS by design (nes test) |
| Logic faces | = / ✓ | Type roles mapped (A5); touch steppers under `steppers.touch.test.ts` |
| NES editor, keyboard, equation views | ✓ | A17. Keyboard already on shell tokens |
| Docs viewer | ✓ | A19; geometry in system.css |
| Gosling | ✓ | A18; geometry in system.css, skin in gui.css |
| Chinese / English layout | … | Static check only: no new fixed widths depend on label length; touched rules use ellipsis / wrap. Needs a browser pass (§5) |

## 5. Verification still owed (not done here)

This patch was written from the source. Typecheck, tests, build and screenshots were not run here. Run them before merging:

1. `npm run typecheck`, `npm test`, `npm run build`. The CSS contract tests (`layout.contract.test.ts`, `typography.test.ts`, `steppers.touch.test.ts`) read the stylesheets. None of the strings they match were changed.
2. Screenshots, before and after, at 1440 × 900, 820 × 1180 (tablet) and 390 × 844 (phone, touch), in English and 简体中文:
   - The library's module grid: every family, especially File, Projector, Third-Party, Timekeeping, Logic. Check titles end on the body's right edge (CHANGE 1, 2).
   - A File node empty, full (picture, .XLSX), missing, and with a file dragged over it. Check the ring corner and badge (CHANGE 3), and the name offset (CHANGE 4).
   - The Projector face showing a song, a video, a file with a picture and a file with text. Check picture → name → detail rows (CHANGE 4).
   - A Text node next to a Projector showing text (CHANGE 7).
   - Projector window: image, plot, PDF, video, audio, number, spreadsheet, slides, document, archive. Meter window with a 2D curve and legend. Map and Globe windows on a phone.
   - The media player in a narrow frame (a tall phone video) and on a touch device.
   - A Calculus Engine and a Linear Algebra Engine; an invalid expression in the inspector's equation editor; Gosling's voice settings.
   - Type a variable name in an inspector field and in the NES editor, check the list, then repeat on a touch device.
3. Canvas zoom at 25%, 100%, 200%: titles, pins and wires must not move. This pass leaves pin geometry alone.

## 6. Adding a style

- A node face: use `--n-*` tokens. If a value isn't covered, add a token here and in `tokens.css`. Don't add a literal.
- A shell surface: geometry goes in system.css (or views.css for stages), skin in gui.css. Use shell tokens only.
- Never declare a font family outside typography.css. To set a code face, use `var(--code)`.
