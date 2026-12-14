import fs from 'fs';
import { open, enter, VP } from './lib.mjs';
const tag = process.argv[2] || 'after';
const dir = '/home/user/sandbox/docs/redesign/shots'; const res = [];
for (const [name, vp] of Object.entries(VP)) {
  const touch = vp[0] < 900;
  const { browser, page, errors } = await open({ vp, touch, init: () => { let p = 'default'; window.__reqs = 0; Object.defineProperty(Notification, 'permission', { get: () => p, configurable: true }); Notification.requestPermission = () => { window.__reqs++; return new Promise(() => {}); }; } });
  const rec = { vp: name };
  try {
    await enter(page);
    const mobile = (await page.locator('.toolbar-m').count()) > 0;
    const more = async (re) => { await page.locator('.toolbar-m [aria-haspopup=menu]').first().click(); await page.waitForTimeout(250); await page.locator('.menu-pop button').filter({ hasText: re }).first().click(); await page.waitForTimeout(500); };
    if (mobile) await more(/Toggle module library/);
    const item = page.locator('.lib .lib-item[aria-label*="Notif"]').first();
    await item.focus({ timeout: 3000 }).catch(() => {}); await page.keyboard.press('Enter'); await page.waitForTimeout(500);
    const measure = () => page.evaluate(() => {
      const R = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const btn = document.querySelector('[data-testid=request-permission]'); const line = document.querySelector('.out-status .status-line'); const insp = document.querySelector('aside.insp');
      const sc = insp && btn ? (() => { let e = btn.parentElement; while (e && e !== insp && !/(auto|scroll)/.test(getComputedStyle(e).overflowY)) e = e.parentElement; return e; })() : null;
      return { btn: R(btn), line: R(line), insp: R(insp), scroller: R(sc), docOverflowX: document.documentElement.scrollWidth > innerWidth + 1 };
    });
    let m = await measure();
    if (!m.btn && mobile) { await more(/Toggle inspector/); m = await measure(); }
    rec.sel = m; rec.mobile = mobile;
    if (m.btn) {
      const b = m.btn, l = m.line, i = m.insp;
      rec.checks = { inInspector: b.l >= i.l - 0.5 && b.r <= i.r + 0.5, belowLine: b.t >= l.b - 0.5, gap: Math.round(b.t - l.b), leftAligned: Math.abs(b.l - l.l) < 1, h: Math.round(b.h), touchOK: !touch || b.h >= 44 - 0.5, noPageHScroll: !m.docOverflowX };
      await page.screenshot({ path: `${dir}/notify-${name}-${tag}.png` });
      const btn = page.locator('[data-testid=request-permission]');
      await btn.scrollIntoViewIfNeeded().catch(() => {});
      await btn.dblclick(); await page.waitForTimeout(300);
      rec.busy = await page.evaluate(() => { const b = document.querySelector('[data-testid=request-permission]'); return { reqs: window.__reqs, text: b?.textContent, disabled: b?.disabled, busy: b?.getAttribute('aria-busy') }; });
      // deselect, reselect
      await page.keyboard.press('Escape'); await page.locator('.canvas, main').first().click({ position: { x: 8, y: 8 } }).catch(() => {});
      await page.waitForTimeout(300); rec.deselectedHasBtn = !!(await page.locator('[data-testid=request-permission]').count());
      await page.locator('.node:not(.preview)').first().click({ force: true }).catch(() => {}); await page.waitForTimeout(400);
      const m2 = await measure(); rec.reselected = m2.btn ? { sameLeft: Math.abs(m2.btn.l - m.btn.l) < 1, sameTop: Math.abs(m2.btn.t - m.btn.t) < 2 } : null;
    }
  } catch (e) { rec.error = String(e).slice(0, 200); }
  rec.errors = errors.slice(0, 3); res.push(rec); await browser.close();
}
fs.writeFileSync(`/tmp/logs/notify-${tag}.json`, JSON.stringify(res, null, 1));
for (const r of res) console.log(r.vp, JSON.stringify(r.checks), JSON.stringify(r.busy), r.reselected ? JSON.stringify(r.reselected) : '', r.error || '', r.sel?.btn ? '' : 'NO BTN');
