import { chromium } from 'playwright';
import path from 'path';
const [, , file, kind = 'projector', sels = '.modal-head,.modal-body,.pw-bar,.pw-bar .btn,.pw-pre', w = '1440', h = '900'] = process.argv;
const b = await chromium.launch(); const p = await (await b.newContext({ viewport: { width: +w, height: +h } })).newPage();
await p.goto('file://' + path.resolve(file)); await p.waitForFunction(() => window.__ns);
await p.evaluate((k) => window.__ns.useStore.getState().openDialog(k, k === 'projector' ? { value: 'a\nb', title: 'T' } : undefined), kind);
await p.waitForTimeout(500);
const r = await p.evaluate((sels) => sels.split(',').flatMap((s) => [...document.querySelectorAll(s)].slice(0, 6).map((e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return `${s} x${r.x.toFixed(0)} y${r.y.toFixed(1)} w${r.width.toFixed(0)} h${r.height.toFixed(1)} pad[${c.padding}] mar[${c.margin}] bd[${c.borderTopWidth}/${c.borderBottomWidth}] fs${c.fontSize} lh${c.lineHeight} gap${c.gap}`; })), sels);
console.log(r.join('\n')); await b.close();
