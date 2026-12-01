// usage: node shoot.mjs <index.html> <outDir> [viewports=d,m,s] [langs=en,zh-Hans,zh-Hant] [only=regex]
import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

const [, , file, out, vpArg = 'd,m,s', langArg = 'en,zh-Hans,zh-Hant', only = '.'] = process.argv;
fs.mkdirSync(out, { recursive: true });
const VP = { d: [1440, 900], m: [402, 874], s: [360, 800] };
const LONG = 'The quick brown fox jumps over the lazy dog. 敏捷的棕色狐狸跳過了懶狗。\n'.repeat(18) + 'averyveryveryverylongfilenamewithoutanyspacesatall_final_v2_FINAL.tar.gz';
const TYPES = ['comment', 'by', 'clock', 'sense', 'hearing', 'device', 'memory', 'setlanguage', 'projector', 'engine-calculus', 'actor-fileconv', 'attention', 'emotion', 'decision'];

const browser = await chromium.launch();
const report = [];
for (const v of vpArg.split(',')) for (const lang of langArg.split(',')) {
  const [w, h] = VP[v];
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: v !== 'd', isMobile: v !== 'd' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  page.on('pageerror', (e) => errs.push('PAGEERR ' + String(e).slice(0, 200)));
  await page.goto('file://' + path.resolve(file));
  await page.waitForFunction(() => window.__ns, null, { timeout: 20000 });
  await page.evaluate(async (lang) => { const s = window.__ns.useStore.getState(); s.setLanguage(lang, { persist: false }); }, lang);
  await page.waitForTimeout(400);
  const tag = `${v}-${lang}`;
  const shot = async (name, opts = {}) => {
    if (!new RegExp(only).test(name)) return;
    await page.waitForTimeout(350);
    await page.screenshot({ path: `${out}/${name}-${tag}.png`, ...opts });
  };
  const S = (fn, ...a) => page.evaluate(fn, ...a);
  await S((types) => {
    const st = window.__ns.useStore.getState();
    types.forEach((t, i) => { st.addNodeAt(t, 80 + (i % 5) * 230, 80 + Math.floor(i / 5) * 190); });
  }, TYPES);
  await S(() => { window.__ns.useStore.getState().setUi({ lib: false, insp: false }); });
  await page.waitForTimeout(300);
  await shot('01-main-closed-panels');
  await S(() => { window.__ns.useStore.getState().setUi({ lib: true, insp: false }); });
  await shot('02-library-modules');
  for (const tab of ['presets', 'examples']) {
    await S((t) => window.__ns.useStore.getState().setUi({ lib: true, libTab: t }), tab);
    await shot(`03-library-${tab}`);
  }
  await S(() => { const st = window.__ns.useStore.getState(); st.setUi({ libTab: 'modules', lib: false, insp: true }); const ids = Object.keys(st.project.graph.nodes); st.select([ids[ids.length - 5]]); });
  await shot('04-inspector-node');
  await S(() => { const st = window.__ns.useStore.getState(); const ids = Object.keys(st.project.graph.nodes); st.select([ids[8]]); });
  await shot('05-inspector-projector');
  await S(() => { const st = window.__ns.useStore.getState(); st.select([]); st.setUi({ insp: false, lib: false }); });
  const nm = (await page.$$('.toolbar .menu > button')).length;
  for (let i = 0; i < nm; i++) {
    const btns = await page.$$('.toolbar .menu > button');
    await btns[i].click().catch(() => {});
    await shot(`06-menu-${i}`);
    await page.keyboard.press('Escape');
    await page.mouse.click(w / 2, h - 20);
  }
  const dlg = async (name, kind, arg) => {
    if (!new RegExp(only).test(name)) return;
    await S(([k, a]) => { if (a && a.title === 'Delete everything?') a.onConfirm = () => {}; window.__ns.useStore.getState().openDialog(k, a); }, [kind, arg]);
    await shot(name);
    await S(() => window.__ns.useStore.getState().openDialog(null));
  };
  await dlg('10-dlg-settings', 'settings');
  await dlg('11-dlg-docs', 'docs');
  await dlg('12-dlg-templates', 'templates');
  await dlg('13-dlg-projects', 'projects');
  await dlg('14-dlg-share', 'share');
  await dlg('15-dlg-projector-text', 'projector', { value: LONG, title: 'Long text' });
  await dlg('16-dlg-projector-list', 'projector', { value: [1, 2, 3, { a: 'x', b: [1, 2] }], title: 'List' });
  await dlg('17-dlg-projector-number', 'projector', { value: 3.14159, title: 'Number' });
  await dlg('18-dlg-confirm', 'confirm', { title: 'Delete everything?', body: 'This will remove all of the nodes in this program and cannot be undone.', confirm: 'Delete', danger: true });
  await dlg('19-dlg-group', 'group');
  await dlg('20-dlg-meter', 'meter');
  await page.keyboard.press('Control+j');
  await shot('22-gosling');
  await page.keyboard.press('Control+j');
  await S(() => window.__ns.useStore.getState().setUi({ status: true, lib: true, insp: true }));
  await shot('23-all-panels');
  report.push({ tag, errs: [...new Set(errs)].slice(0, 6) });
  await ctx.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
