// Builds the two tiny "Nicque Symbols" faces that draw the clock / pause glyphs of the nodes
// (⏰ Alarm, ⏱ Stopwatch, ⏲ Timer, ⏸ Pulse) as plain monochrome Unicode text, never as colour emoji.
//
//   npm i --no-save subset-font @fontsource-variable/noto-emoji @fontsource/noto-sans-symbols-2
//   node scripts/build-symbol-font.mjs
//
// Source: Noto Emoji (monochrome, variable weight) for the clocks, Noto Sans Symbols 2 for the plain two-bar pause (both SIL OFL 1.1). Output: src/assets/fonts/NicqueSymbols-*.woff2
import subsetFont from 'subset-font';
import fs from 'node:fs';

const emoji = 'node_modules/@fontsource-variable/noto-emoji/files/';
const sym2 = 'node_modules/@fontsource/noto-sans-symbols-2/files/';
const jobs = [
  { from: emoji + 'noto-emoji-3-wght-normal.woff2', text: '\u23F0\u23F1\u23F2', to: 'src/assets/fonts/NicqueSymbols-clock.woff2' },
  { from: sym2 + 'noto-sans-symbols-2-symbols-400-normal.woff2', text: '\u23F8', to: 'src/assets/fonts/NicqueSymbols-pause.woff2' },
];
for (const j of jobs) {
  const out = await subsetFont(fs.readFileSync(j.from), j.text, { targetFormat: 'woff2' });
  fs.writeFileSync(j.to, out);
  console.log(j.to, out.length, 'bytes');
}
