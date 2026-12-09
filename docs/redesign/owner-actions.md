# Owner actions

Only items that cannot be settled by code inspection. Nothing here was done on the owner's behalf.

## Authorisation needed (not performed)
1. **package.json** still says `name: bionic-visual-programming-environment`, a description that says “sensors, nuclei and behaviors”, and a `homepage`/`repository` pointing at the old repository name. These are also deployment identity. Decide on the target values; they were left untouched (A-01).
2. **deploy-to-github.sh** creates a repo with the description “Neural Studio - a bionic visual programming environment”, commits as “Neural Studio”, and checks the live page for the string “Neural Studio” (which the app no longer contains, so that check would fail). README and the workflow still mention the old repository name. Decide the intended public name and update together.
3. **Commit / push / deploy** of this working tree. Nothing was committed.

## Evidence the owner must supply
4. **Provenance of the code.** The clone available here is shallow: one commit (`79d1bb2`, author `maxander08`). The earlier history (including commits authored “Neural Studio”), the original prompts / specifications given to the AI tool, and any reference material used are not available. State what was used as input, and whether any reference-product text, strings or assets were pasted in (A-15).
5. **Noto Sans SC / TC subsets** (`src/assets/fonts/NotoSans*-subset.woff2`): which upstream version, how they were subset, and by what script (A-16).
6. **Commit Mono** copyright holder line (missing from the `@fontsource` licence file) and the copyright lines of Noto Emoji / Noto Sans Symbols 2 (A-16, A-17).
7. **City list** (`src/core/data/cities.ts`, `city-data.mjs`): how the list was chosen and edited; and the origin of any hand-made Chinese place names (A-18).
8. **Pantone name list** (`src/core/pantonenames.ts`): licence of the upstream list and your right to redistribute Pantone names (A-18, new finding).
9. **TT Autonomous**: the font stack requests it first (`src/index.css`, `src/ui/typography.css`). It is not bundled, so nothing is distributed, but the stack was kept as-is because the brief says to keep font families. Confirm you hold a licence if you want it named at all, and confirm it was your own choice rather than copied from the reference product.

## Decisions
10. Open model/caption names in `docs/redesign/terminology.md` (Sense, Knowledge, Imagination, Fear, Emotion; “Hub/Center” captions; anatomical sensor captions).
11. Whether the independent visual identity should go beyond the scoped changes made (see `release-readiness.md`, A-13).
12. Gosling: keep the James Gosling naming rationale as is (it is documented in code and nothing implies endorsement).

## Qualified professional review
13. **Trademark clearance of “Nicque”** (also “Younicque”, “Thinknicque”) in every intended market. No search was performed (A-21).
14. **Copyright / derivative-work review** of the interface, wording and behaviour reproduced from NEURO by THIX (A-15).
15. **Third-party marks and platform terms** for the eleven connected services (A-19).
16. **Licence compliance** for redistributed npm packages in the single-file bundle (MIT/BSD/Apache notices) and for the font subsets.
