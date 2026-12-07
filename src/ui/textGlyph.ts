// Node glyphs are plain Unicode symbols. A handful of them (⏰ ⏱ ⏲ ⏸ and a few arrows) also exist as colour emoji,
// and phones draw those with their emoji font. U+FE0E (variation selector-15) asks for the text form, and the
// bundled “Nicque Symbols” face (typography.css) provides it, so every device draws the same monochrome glyph.

const TEXT_FORM = '\uFE0E';
const EMOJI_FORM = /\uFE0F/g;

/** Codepoints that have a colour-emoji form and must be pinned to their text form. */
const EMOJI_CAPABLE = /[\u2194-\u2199\u21A9\u21AA\u231A\u231B\u2328\u23CF\u23E9-\u23F3\u23F8-\u23FA\u25AA\u25AB\u25B6\u25C0\u25FB-\u25FE\u2600-\u2604\u260E\u2611\u2614\u2615\u2618\u261D\u2620\u2622\u2623\u2626\u262A\u262E\u262F\u2638-\u263A\u2640\u2642\u2648-\u2653\u265F\u2660\u2663\u2665\u2666\u2668\u267B\u267E\u267F\u2692-\u2697\u2699\u269B\u269C\u26A0\u26A1\u26A7\u26AA\u26AB\u26B0\u26B1\u26BD\u26BE\u26C4\u26C5\u26C8\u26CE\u26CF\u26D1\u26D3\u26D4\u26E9\u26EA\u26F0-\u26F5\u26F7-\u26FA\u26FD\u2702\u2705\u2708-\u270D\u270F\u2712\u2714\u2716\u271D\u2721\u2728\u2733\u2734\u2744\u2747\u274C\u274E\u2753-\u2755\u2757\u2763\u2764\u2795-\u2797\u27A1\u27B0\u27BF\u2934\u2935\u2B05-\u2B07\u2B1B\u2B1C\u2B50\u2B55\u3030\u303D\u3297\u3299]/g;

/** The same glyph, always in its monochrome text form. Other characters (letters, digits, `#`) are returned untouched. */
export function textGlyph(glyph: string): string {
  return glyph.replace(EMOJI_FORM, '').replace(EMOJI_CAPABLE, (c) => c + TEXT_FORM);
}
