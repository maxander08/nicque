# Terminology register

Source of truth in code: `src/core/lexicon.ts` (visible names, legacy aliases, retired terms). Contract tests:
`src/core/lexicon.test.ts`. English text is the localisation key; zh-Hans lives in `src/i18n/hans/*.ts`
(`hans/lexicon.ts` holds the new labels) and zh-Hant is **generated** from it with `npx vite-node scripts/i18n/gen-hant.ts`.

**What never changes:** internal `Category` values, module ids (`type`), parameter keys, the signal fields (`value`, `strength`,
`time`), the `NS1.` share-code prefix. Saved programs, templates and share codes store only those, so they load unchanged.

## Sections (visible names)

| Internal `Category` | Was shown as | Now shown as | Tag on a module |
| --- | --- | --- | --- |
| `Sensor` | Sensors | **Inputs** | Input |
| `Nucleus` | Nuclei | **Models** | Model |
| `Third-Party Nucleus` | Third-party nuclei | **Connected services** | Connected service |
| `Behavior` | Behaviors | **Outputs** | Output |

The Settings switch, the Inspector notice, the library, the docs tree and Gosling's category words follow these names.
Gosling still understands the old words (“sensors”, “nuclei”, “behaviors”).

## Renamed modules

| Module id | Was | Now | Basis checked against the implementation |
| --- | --- | --- | --- |
| `plastic` | Plastic Nerve | **Range Map** | Maps an input range onto an output range through a curve. |
| `hyponerve` | Hyponerve | **Change Filter** | Passes a value only when a change rule matches. |
| `hypernerve` | Hypernerve | **Signal Selector** | Picks a winner among up to three inputs by priority, strength, recency or override. *Deviation from the earlier proposal “Priority Merge”:* three of the four policies are not about priority. |
| `firing` | Firing Rate Control | **Rate Limiter** | Throttle or drop to cap a rate. |
| `nap` | Nap | **Cooldown** | Refractory mode is a cooldown. Its Suspend mode is really a hold; caveat recorded. |
| `vital` | Vital / Vital Indicator | **Indicator** | A filled/hollow dot. |
| `projector` | Projector | **Display** | General-purpose display for any value, with a full-size window. |
| `by` | caption “Biomark” | caption **Credit** | A plain text label, not a signature. |

All old names remain searchable in the library, and Gosling resolves them (`LEGACY_ALIASES`). `Display` was checked for collisions:
the 2D Graph setting that was called “Display” is now “Display style”.

Chinese: Display 显示器 / 顯示器, Range Map 范围映射, Change Filter 变化过滤, Signal Selector 信号选择器, Rate Limiter 速率限制器,
Cooldown 冷却, Indicator 指示器, Inputs 输入, Models 模型, Connected services 已连接服务, Outputs 输出. Mathematical “projection”
(投影) was deliberately left alone: only the module name 投影器/投影仪 was replaced.

## Decisions kept (and why)

| Term | Decision |
| --- | --- |
| Envelope | Kept. Standard signal-processing term and accurate (A-06). |
| Strength weight (edge) | **Kept.** `strength` is a distinct quantity carried next to `value`; “Level” would suggest the value itself and would be less accurate. Field names are serialised. Open design question, not a defect. |
| Pin-to-pin wiring | Unchanged; standard convention (A-14). |
| Reward, Attention, Memory, Decision, State | Kept. Standard ML / computing terms that describe the module. |

## Open naming decisions (owner)

Reviewed against what each module does; **not renamed in this pass** because a rename touches docs, recipes, templates, Gosling
copy and both Chinese dictionaries and the audit says to rename only with understanding:

| Id | Current | What it does | Candidate if the owner wants a change |
| --- | --- | --- | --- |
| `sense` | Sense (caption “Sense Hub”) | Normalises raw input into a 0–1 level plus an onset flag | Level Detector |
| `knowledge` | Knowledge (“Knowledge Hub”) | Runs classification / analysis packages | Analyzer |
| `imagination` | Imagination (“Imagination Hub”) | Runs prediction, scoring, generator packages | Predictor |
| `fear` | Fear (“Fear Center”) | Leaky accumulator with an alarm threshold | Alarm Accumulator |
| `emotion` | Emotion (“Emotion Center”) | Two-axis mood sketch driven by reward and fear | Mood |
| input captions | Visual / Auditory / Vestibular / Somatic Sensor | Camera, microphone, device motion, device info | Camera / Microphone / Motion / Device input |

“Hub / Center” captions and anatomical sensor captions still carry the earlier nervous-system metaphor. The module `name`
(what users read first) is already purpose-first for most of them.

## Known remaining legacy wording

* Documentation articles (`src/ui/docs/content.ts`, `recipes.ts`) are English only (no zh dictionary exists for article bodies), and
  still use “sensor” in prose where it is the correct technical word (a motion sensor is a sensor).
* The internal names `nuclei.ts`, `sensors.ts`, `Category` values and ids such as `family: 'sense'` remain in source by design.
