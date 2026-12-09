# Third-party notices

This file lists third-party material that Nicque redistributes, what is known about its licence, and what is **not yet verified**.
It is an inventory compiled from the repository (package manifests, build scripts and file headers). It is **not legal advice**
and it does not claim that every obligation has been reviewed by a qualified person. Open items are collected in
[docs/redesign/owner-actions.md](docs/redesign/owner-actions.md).

The production build is a single `dist/index.html`. The font licence notice below is therefore also embedded in that file as an
HTML comment (see `index.html`), so the notice travels with the bundled font software.

## 1. Fonts (SIL Open Font License 1.1)

| Font | Source in this repo | Copyright line as shipped | Verified |
| --- | --- | --- | --- |
| Instrument Sans | `@fontsource/instrument-sans` 5.3.1 | Copyright 2022 The Instrument Sans Project Authors (https://github.com/Instrument/instrument-sans) | Licence text read from the package's `LICENSE` file. |
| JetBrains Mono | `@fontsource/jetbrains-mono` 5.3.1 | Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono) | Licence text read from the package's `LICENSE` file. |
| Commit Mono | `@fontsource/commit-mono` 5.3.1 | **Not present in the package's `LICENSE` file.** | The OFL 1.1 applies per the package; the copyright holder line must be added from the upstream project. **Open.** |
| Noto Sans SC / Noto Sans TC (subsets) | `src/assets/fonts/NotoSansSC-subset.woff2`, `NotoSansTC-subset.woff2` | Copyright The Noto Project Authors (expected, upstream https://github.com/notofonts) | The README states OFL 1.1, but the subsets are committed binaries with no recorded source version or build script. **Origin of the subsetting must be confirmed by the owner. Open.** |
| Nicque Symbols (clock, pause) | `src/assets/fonts/NicqueSymbols-clock.woff2`, `NicqueSymbols-pause.woff2` | Derived from Noto Emoji (clocks U+23F0–23F2) and Noto Sans Symbols 2 (pause U+23F8) | `scripts/build-symbol-font.mjs` documents the inputs: both are OFL 1.1 fonts, subset to four glyphs with `subset-font`. The outlines are **not hand-drawn by Nicque**; they are subsets of those fonts. Copyright lines for the two source fonts must be added. **Open.** |

A subset or conversion of OFL software is a modified version. If a source font declares a *Reserved Font Name*, the modified file
must not use it; the "Nicque Symbols" name avoids this, but the declared reserved names of the Noto sources have not been checked.
**Open.**

### SIL Open Font License 1.1 (applies to the fonts above)

```
-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT
OF COPYRIGHT, PATENT, TRADEMARK, OR OTHER RIGHT. IN NO EVENT SHALL THE
COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
INCLUDING ANY GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL
DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM
OTHER DEALINGS IN THE FONT SOFTWARE.
```

## 2. Geographic and place data

| Data | Where | Source (from script headers) | Obligation / status |
| --- | --- | --- | --- |
| Land and border outlines | `src/core/data/land.ts` via `scripts/build-land.mjs` | Natural Earth 110 m, through the `world-atlas` npm package | Natural Earth is public domain. No attribution is required, but crediting it is good practice. |
| City coordinates and Chinese city / country names | `src/core/data/places.ts`, `cities.ts` via `scripts/build-places.mjs`, `city-data.mjs` | GeoNames (`cities1000`, `countryInfo`, `alternateNamesV2`) | **GeoNames is CC BY 4.0: attribution is required.** No attribution is currently shown in the application or README before this change. See "Attribution" below. Which cities are included and how the lists were edited by hand is not recorded. |
| Chinese labels filled in from Wikidata | `scripts/fetch-wikidata-names.mjs` | Wikidata (CC0) | No attribution required. Per-label origin is not recorded. |
| Pantone colour names with sRGB approximations | `src/core/pantonenames.ts` | "Built from the open pantone-colors list (Margaret2/pantone-colors)" | **Pantone is a proprietary colour system and a registered trademark. The licence of the upstream list and the right to redistribute the names have not been established. Requires owner / professional review.** |

### Attribution

Contains information from GeoNames (https://www.geonames.org), licensed under CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). Land outlines: Natural Earth (public domain).

## 3. npm runtime dependencies

Licences below were read from each installed package's `package.json`. Transitive dependencies were not audited here.

| Package | Version | Licence |
| --- | --- | --- |
| react, react-dom | 19.2.6 | MIT |
| zustand | 5.1.0 | MIT |
| fflate | 0.8.3 | MIT |
| qrcode-generator | 2.0.4 | MIT |
| maplibre-gl | 6.21.0 | BSD-3-Clause |
| pdfjs-dist | 4.10.38 | Apache-2.0 |
| clsx, tailwind-merge | 2.1.1, 3.4.0 | MIT (not re-verified in this pass) |

The licence texts of these packages are not reproduced in the single-file build. Whether the minified bundle must carry them
(MIT and BSD require the notice to accompany *copies*; Apache-2.0 additionally requires its text and any NOTICE file) has not been
reviewed by a qualified person. **Open.**

## 4. Third-party service names and marks

Several modules refer to other companies' services (see `docs/redesign/third-party-services.md`). The names are used only to say
which service a module embeds or links to. Nicque is not affiliated with, sponsored by or endorsed by any of them. All
trademarks belong to their owners. Branding and platform-terms questions are listed in the owner action list.

## 5. Inspiration, not a dependency

Nicque was heavily inspired by NEURO by THIX, as stated by the project owner. See `docs/redesign/originality-audit.md`.
