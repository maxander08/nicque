import { launch } from './launch.mjs';
export const BASE = process.env.BASE || 'http://127.0.0.1:5199/';
export const VP = { 'xl-1920x1080': [1920, 1080], 'desk-1440x900': [1440, 900], 'compact-1280x800': [1280, 800], 'laptop-1024x768': [1024, 768], 'tablet-820x1180': [820, 1180], 'mobile-390x844': [390, 844], 'small-360x800': [360, 800], 'landscape-844x390': [844, 390] };
export async function open({ vp = [1440, 900], settings = {}, lang, touch = false, reduced = 'no-preference', init } = {}) {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: touch, isMobile: touch, reducedMotion: reduced });
  await ctx.addInitScript(([st, l]) => { try { if (!sessionStorage.getItem('qa-init')) { sessionStorage.setItem('qa-init', '1'); const s = { ...JSON.parse(localStorage.getItem('ns:settings') || '{}'), ...st }; if (l) s.language = l; localStorage.setItem('ns:settings', JSON.stringify(s)); } } catch {} }, [settings, lang]);
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
  await page.goto(BASE, { waitUntil: 'load' }); await page.waitForTimeout(800);
  return { browser, page, errors };
}
export async function enter(page) {
  await page.locator('.wl-cta button, .wl-cta a').first().click();
  await page.waitForSelector('.toolbar', { timeout: 8000 }); await page.waitForTimeout(600);
}
export async function addByLabel(page, re) {
  await page.keyboard.press('Escape');
  const item = page.locator('.lib .lib-item').filter({ has: page.locator('*') }).locator('xpath=.').and(page.locator(`[aria-label*="${re}"]`)).first();
  await item.focus(); await page.keyboard.press('Enter'); await page.waitForTimeout(400);
}
