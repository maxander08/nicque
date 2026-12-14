# Nicque UI reconstruction — audit ledger

Status vocabulary: NOT STARTED · IN PROGRESS · VERIFIED PASS · FAILED · BLOCKED · NOT VERIFIED.
A task is never complete because source was edited; evidence is recorded next to each status.

## 1. Recovery and environment baseline (Phase A)

| Item | Finding |
|---|---|
| Workspace at start | Blank Vite+React+Tailwind template (`src/App.tsx` "Ready to build", no `.git`, no `docs/`, no `qa-tools/`). **No Nicque checkout and no prior-session changes existed.** |
| Action | `git clone https://github.com/maxander08/nicque` into `/tmp/nicque` (remote reachable), then copied the checkout (incl. `.git`) into the project root so `npm run build` builds Nicque. Only the template's 8 scaffold files were replaced. No user work was lost (none existed). |
| Remote / branch / HEAD | `origin` = github.com/maxander08/nicque · `main` · `9faacf8` ("Make the canonical component system the only control layer…") |
| Working tree after clone | clean (no staged / unstaged / untracked files). No earlier ledger. |
| Dev servers / test processes found | none |
| Baseline `tsc --noEmit` | exit 0 |
| Baseline `vitest run` | see §6 (run before any edit) |
| Browser for screenshots | none installed in sandbox; local-only Playwright install attempted in `/tmp/pw` (outside repo, not in package.json) — see §7 |

Safeguards respected: no `git add`, no commit, no push, no reset/clean; `nicque-src.txt` not present/never staged.

## 2. Original design-system state (before this work)

* Canonical layer `src/ui/glass/kit.tsx` (Tip, Button, Pressable, IconButton, TextField, TextArea, SearchField, Switch, Checkbox, Segmented, Select, Slider, Stepper, FilePick, Combo) implemented on a **vendored shadcn "Liquid Glass" library** `src/components/ui/*` (27 files, ~17.5k lines: `liquid-gl`, `liquid-lens`, `liquid-surface`, `liquid-snapshot`, `liquid-indicator`, `liquid-glass-provider` + glass button/switch/slider/select/dropdown/drawer/popover/dialog/tabs/…).
* `src/glass/glass.css` — `@import "tailwindcss"` (the only Tailwind entry) + `--liquid-*` tokens + neutral shadcn tokens.
* `src/ui/glass/glass-shell.css` — neutral palette (`--g-*`, `--k-*` re-points), radius ladder, shell chrome, `backdrop-filter` on menus/modal/toast/toolbar, `.out-status*` (Notify layout).
* `src/ui/material.css` — `html[data-glass=on|off]` material, Reduce-Motion CSS policy, `.k-press`, `.k-pop`.
* `src/ui/appearance.tsx` — `AppearanceRoot` wrapping `LiquidGlassProvider` + `MotionConfig`; `applyAppearance({glass, reduceMotion})`.
* Settings (`src/state/store.ts`): `glass: boolean` field + sanitizer; Settings dialog "Liquid Glass" switch; `index.html` pre-paint writes `data-glass` + `data-motion`.
* Other `backdrop-filter`: `shell.css` (menus/toast/minimap), `geometry.css`, `welcome.css`.
* Fonts: `src/ui/typography.css` + `src/index.css` @font-face (TT Autonomous local, NS Fallback Mono = JetBrains Mono), `@fontsource/*` — **protected, not touched**.

## 3. Plan / phases

| Phase | Status |
|---|---|
| A Recovery & baseline | IN PROGRESS → see log |
| B Architecture: new neutral kit `src/ui/kit/{kit.tsx,kit.css}` on `@base-ui/react` | NOT STARTED |
| C Remove Liquid Glass (components, provider, CSS, setting, pre-paint, i18n, tests) + settings migration | NOT STARTED |
| D Canonical migration of consumers (import path `glass/kit` → `kit/kit`) | NOT STARTED |
| E Node-by-node inspector audit | NOT STARTED (needs browser) |
| F Notify permission-button defect | NOT STARTED |
| G–I Spacing / motion / responsive / regression | NOT STARTED |

## 4. Log

(appended below as work proceeds)
