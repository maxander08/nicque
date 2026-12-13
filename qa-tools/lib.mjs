// Shared Playwright helpers for the UI audit (run against `vite --port 5199`).
import { launch } from './launch.mjs';
export const BASE = process.env.BASE || 'http://127.0.0.1:5199/';
export const VIEWPORTS = { 'xl-1920x1080': [1920, 1080], 'desk-1440x900': [1440, 900], 'compact-1280x800': [1280, 800], 'laptop-1024x768': [1024, 768], 'tablet-820x1180': [820, 1180], 'mobile-390x844': [390, 844], 'small-360x800': [360, 800], 'landscape-844x390': [844, 390] };
export async function open({ vp = [1440, 900], glass = true, reduce = false, lang, touch = false } = {}) {
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: vp[0], height: vp[1] }, hasTouch: touch, isMobile: touch, reducedMotion: 'no-preference' });
  await ctx.addInitScript(([g, r, l]) => { try { const s = JSON.parse(localStorage.getItem('ns:settings') || '{}'); s.glass = g; s.reduceMotion = r; if (l) s.language = l; localStorage.setItem('ns:settings', JSON.stringify(s)); } catch {} }, [glass, reduce, lang]);
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text().slice(0, 300)}`); });
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0, 300)));
  await page.goto(BASE, { waitUntil: 'load' });
  await page.waitForTimeout(700);
  return { browser, page, errors };
}
export async function enterWorkspace(page) {
  const cta = page.locator('.wl-cta button, .wl-cta a').first();
  await cta.click();
  await page.waitForSelector('.toolbar, [role=toolbar]', { timeout: 8000 });
  await page.waitForTimeout(600);
}
