// Automated spacing audit: every visible shell toolbar/button group, measured in the rendered DOM.
import { chromium } from 'playwright'; import path from 'path';
const [, , file, w = '1440', h = '900', lang = 'en'] = process.argv;
const b = await chromium.launch(); const ctx = await b.newContext({ viewport: { width: +w, height: +h }, hasTouch: +w < 500, isMobile: +w < 500 }); const p = await ctx.newPage();
await p.goto('file://' + path.resolve(file)); await p.waitForFunction(() => window.__ns);
await p.evaluate((l) => window.__ns.useStore.getState().setLanguage(l, { persist: false }), lang);
const run = () => p.evaluate(() => {
  const out = [];
  const sel = '.toolbar, .pw-bar, .btn-row, .fs-bar, .modal-head, .panel-head, .menu-pop, .g-chips, .dx-top, .statusbar, .tabs';
  for (const bar of document.querySelectorAll(sel)) {
    const r = bar.getBoundingClientRect(); if (!r.width || !r.height) continue;
    const kids = [...bar.querySelectorAll('button, input, select')].filter((k) => { const kr = k.getBoundingClientRect(); return kr.width && kr.height && bar.contains(k); });
    if (!kids.length) continue;
    const rects = kids.map((k) => k.getBoundingClientRect());
    const top = Math.min(...rects.map((x) => x.top)) - r.top, bot = r.bottom - Math.max(...rects.map((x) => x.bottom));
    const hs = [...new Set(rects.map((x) => Math.round(x.height)))];
    out.push(`${bar.className.toString().slice(0, 28).padEnd(28)} h${r.height.toFixed(0).padStart(3)} top${top.toFixed(0).padStart(3)} bot${bot.toFixed(0).padStart(3)} ctlH[${hs.join(',')}]`);
  }
  return out;
});
const all = new Set();
const grab = async (tag) => { for (const l of await run()) all.add(l); };
await grab('main');
for (const k of ['settings', 'templates', 'projects', 'share', 'docs', 'group', 'projector']) {
  await p.evaluate((k) => window.__ns.useStore.getState().openDialog(k, k === 'projector' ? { value: 'abc\ndef', title: 'T' } : undefined), k);
  await p.waitForTimeout(300); await grab(k);
  await p.evaluate(() => window.__ns.useStore.getState().openDialog(null));
}
await p.evaluate(() => window.__ns.useStore.getState().setUi({ lib: true, insp: false })); await p.waitForTimeout(300); await grab('lib');
console.log([...all].join('\n')); await b.close();
