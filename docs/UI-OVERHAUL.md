# Nicque UI overhaul — design system, change summary and QA report

All work lives in the original repository. Nothing here replaces or re-implements the application.

## 1. Design system

**One spacing factor: `S = 4px`.** It is defined once in `src/ui/tokens.css`; every gap, padding, margin and
control height in the shell is a multiple of it. `src/ui/system.css` is the single place that applies the
tokens to shell surfaces. The earlier layers (`index.css`, `shell.css`, `gui.css`) keep colour and skin.

| Token | Value | Used for |
| --- | --- | --- |
| `--s-1` | 4 | icon-only clusters, tag padding, label → field |
| `--s-2` | 8 | button ↔ button, icon ↔ label, toolbar-band padding, helper text under a control |
| `--s-3` | 12 | control inner padding (x), panel gutter, related blocks |
| `--s-4` | 16 | field ↔ field, group ↔ group, inspector header |
| `--s-5` | 20 | window gutter (desktop), section ↔ section |
| `--s-6` | 24 | label ↔ shortcut in menus, grid column gap |
| `--s-8` … `--s-12` | 32 … 48 | document-level spacing |

Relationship tokens: `--gap-icon` (S2), `--gap-ctl` (S2), `--gap-ctl-tight` (S1), `--gap-group` (S4),
`--gap-field` (S4), `--gap-sec` (S5), `--pad-ctl-x` (S3), `--pad-bar-y` (S2), `--pad-panel` (S3),
`--pad-win` (S5, S4 at ≤ 520px).

**Controls**: small 24 · default 28 · large 32 (touch: 36 · 40 · 44). Toolbar height = control + 2·S2 =
**44** (touch 56). Menu rows 32 (touch 44). Every control inside a window bar shares one height.

**Typography (sizes only — no font-family is touched)**: 10 (tags, indices) · 11 (metadata, captions) ·
12 (UI labels, buttons, menus, inputs) · 13 (body, dialog titles) · 16 (panel / window headings).
Line heights: 1.25 headings, 1.5 UI, 1.6 reading text; Chinese 1.6 / 1.75.

**Documented exceptions**: 1px hairlines and focus rules are borders, not spacing. The Docs reading column keeps
its own measure. Node faces, pins, the canvas, the minimap and the map keep their own geometry.

## 2. Changed files

| File | Change |
| --- | --- |
| `src/ui/tokens.css` (new) | Spacing scale, control heights, relationships, type scale, touch and narrow-window steps. |
| `src/ui/system.css` (new) | Geometry of toolbar, menus, status bar, toasts, panels, inspector, dialogs, Projector/file-viewer bars, Docs, Gosling. |
| `src/main.tsx` | Imports the two files (tokens first, system layer after `gui.css`, before `typography.css`). |
| `package-lock.json` | Refreshed transitive resolutions; the repository's `package.json` manifest was preserved, including project metadata, scripts and Node engine. |

No application component, store, node, pin, project JSON or data file was edited.

## 3. Defects found and fixed

| # | Defect (measured) | Root cause | Fix |
| --- | --- | --- | --- |
| 1 | Projector "Wrap lines / Copy / Download": 24px buttons in a 28px bar, **2–3px** from a 1px rule; a second hairline (the text frame) 8px below | `.pw-bar` had no padding, `min-height: 28px`, and `gui.css` added `border-bottom`; modal body gutter was 12/14/14 | Bar is one control high, buttons share one height, the duplicate rule is removed, S3 gap to the frame, S5 gutter around it |
| 2 | Same bar on mobile: buttons crowded after wrapping | row gap undefined for the wrapped case | `gap: S2` both axes, touch control height 40 |
| 3 | Toolbar 40px with 6/7px clearance, 2px icon gaps, 7/10/14px separators | three layers disagreeing | 44px band, S1 gaps, S2 separator margins |
| 4 | Inspector action row left "Delete" alone on a second line | flex-wrap with unequal widths | even grid (`auto-fit`, min 96px) |
| 5 | Inspector title swatch 9px + 8px gap vs a hard-coded 18px indent (1px misaligned) | magic number | swatch S2, indent = swatch + gap |
| 6 | Helper text 11px but the "Press Run…" line 12px (also Chinese looked larger) | `.muted` vs `.doc` | one rule, 11px, S2 between paragraphs |
| 7 | Settings: toggle rows and described rows had different gaps | `.field` 14px, doc 0 | field gap S4, helper S2 |
| 8 | First section label in dialogs double-padded (Share: 48px of dead space) | `.modal .sec` 26px margin + body padding | first section exempt, others S5/S3 |
| 9 | Menus 7px/14px, toasts 9/10/9/13, Gosling 10/12/14, Docs 5/7/9px | ad-hoc values | tokens |
| 10 | Tags/badges 5px padding, 9.5/10.5/11.5px sizes | ad-hoc values | S1, 10/11/12px scale |

## 4. UI inventory and verification

Captured with `docs/ui-overhaul/shoot.mjs` (Playwright/Chromium) at **1440×900**, **402×874** (touch) and **360×800** (touch),
in English, 简体中文 and 繁體中文 — 9 combinations × 20 states, before and after.

| Surface | States captured | Status |
| --- | --- | --- |
| Shell: toolbar, status bar | all | verified |
| Workspace + 14 node types (comment, by, clock, sense, hearing, device, memory, setlanguage, projector, engine-calculus, actor-fileconv, attention, emotion, decision) | closed panels / all panels | verified — pixels unchanged by design |
| Library: Modules / Presets / Examples | all | verified |
| Inspector: node, Projector node, program | node + Projector | verified |
| Toolbar menus (File) | open | verified |
| Dialogs: Settings, Docs, Templates, Projects, Share, Confirm, Group, Meter | open | verified |
| Projector window: long text, list, number | open | verified |
| Gosling | open | verified |
| Toasts | not triggered by the harness | **not captured** |
| Projector file viewers (PDF, audio, video, archive, font, hex, slides), Map/Globe, Image window | need real files / network | **not captured** — they share `.pw-bar`/`.pw-col`/`.fs-*`, which were measured on the text viewer |
| Third-party stages and media player (`thirdparty.css`, `mediaplayer.css`, `filestages.css`, `controls.css`) | need network / files | **intentionally not restyled** (cannot be verified) |

## 5. Functional integrity

No `.tsx`/`.ts` file other than `main.tsx` (two CSS imports) changed. No selector in the new files targets
`.node`, `.port*`, `.pin-label`, `.canvas-root`, `.world`, `.wires`, `.minimap` or any node face class, and no
`font-family` is declared. Node interactions, pins, logic, store and persistence are therefore untouched.

## 6. Reproducing the QA

The capture and measurement scripts require Playwright and its Chromium browser installed separately; they are QA-only tools, not application dependencies.

```bash
npm run build                                   # dist/index.html (single file)
node docs/ui-overhaul/shoot.mjs dist/index.html out d,m,s en,zh-Hans,zh-Hant
node docs/ui-overhaul/audit.mjs dist/index.html 1440 900      # toolbar clearances and control heights
npx tsc --noEmit && npx vitest run
```

## 7. Testing report

| Check | Result |
| --- | --- |
| `npm run build` | passes (`dist/index.html`, single file) |
| `npx tsc --noEmit` | exit 0 |
| `npx vitest run` — before | 42 files, 694 tests passed |
| `npx vitest run` — after | 42 files, 694 tests passed |
| Console errors across 9 viewport × language runs (20 states each) | 0 |
| Smoke test of the built file | tokens resolve (`--s` = 4px, toolbar 44px), Run starts the engine, the node font stack is unchanged |
| Spacing audit (`audit.mjs`) | toolbar 40 → 44 with 8/9px clearance; viewer bar controls 24 → 28 (touch 40) with S3 to the surface below; modal head 57 → 53; every control in a bar shares one height |

Regression checks after each shared change: library, inspector, Settings, Docs, Gosling, templates, projects, share,
confirm and Projector were re-captured in all 9 combinations. Defects found in the first pass (items 4, 6, 8 above) were fixed and re-captured.

## 8. Outstanding items

* Toasts, the Projector's PDF/audio/video/archive/font/hex/slides viewers, Map/Globe and the third-party stages could not be reached by the harness (they need real files or network). They share the classes that were measured, but were not photographed.
* `thirdparty.css`, `mediaplayer.css`, `filestages.css`, `controls.css`, `logic.css` and `varassist.css` were not restyled because their rendered result could not be verified.
* The Docs article typography (h1/h2, tables) keeps its own scale. Only the surrounding chrome was brought onto the tokens.
* On phones the toolbar still scrolls horizontally (existing behaviour, unchanged).
* The earlier layers (`index.css`, `shell.css`, `gui.css`) still contain the superseded geometry values; `system.css` overrides them by source order. Consolidating them is a safe follow-up but was kept out of scope to avoid touching skin rules.
