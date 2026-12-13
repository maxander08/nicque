// Sequential node audit: every module in the left sidebar, in sidebar order.
// usage: node qa-tools/sweep.mjs <mode: on|off> <from> <to> [width height]
import fs from 'fs';
import { open, enterWorkspace } from './lib.mjs';
const [mode = 'on', from = '0', to = '9999', W = '1440', H = '900'] = process.argv.slice(2);
const glass = mode === 'on';
const dir = `.qa/audit/${mode}-${W}x${H}`; fs.mkdirSync(dir, { recursive: true });
const { browser, page, errors } = await open({ vp: [+W, +H], glass, reduce: !glass });
await enterWorkspace(page);
const total = await page.locator('.lib .lib-item').count();
console.log('sidebar modules:', total);
fs.writeFileSync(`${dir}/_total.json`, JSON.stringify({ total }));
const NON = `(el) => !(el.closest('[data-slot]') || el.classList.contains('k-press') || el.closest('.node') || el.type === 'file' || (el.getAttribute('aria-hidden') === 'true' && el.tabIndex === -1))`;
for (let i = +from; i < Math.min(+to, total); i++) {
  const rec = { index: i, mode, viewport: `${W}x${H}`, ok: true, notes: [] };
  const e0 = errors.length;
  try {
    await page.keyboard.press('Escape');
    await page.locator('.canvas, main').first().click({ position: { x: 5, y: 5 }, timeout: 2000 }).catch(() => {});
    await page.keyboard.press('Control+a'); await page.keyboard.press('Delete');
    const item = page.locator('.lib .lib-item').nth(i);
    rec.label = (await item.getAttribute('aria-label'))?.replace(/^Add (.*) module\..*$/, '$1');
    await item.focus(); await page.keyboard.press('Enter');
    await page.waitForTimeout(350);
    Object.assign(rec, await page.evaluate((nonSrc) => {
      const non = eval(nonSrc);
      const nodes = document.querySelectorAll('.node:not(.preview)');
      const insp = document.querySelector('aside.insp');
      const ctl = insp ? [...insp.querySelectorAll('button, input:not([hidden]), select, textarea, [role=switch], [role=slider], [role=combobox]')] : [];
      const bad = [...document.querySelectorAll('button, input, select, textarea')].filter((el) => !el.closest('.lib-grid') && non(el)).map((el) => el.outerHTML.slice(0, 110));
      const n = nodes[0]; const r = n?.getBoundingClientRect();
      const cs = n ? getComputedStyle(n) : null;
      return { nodes: nodes.length, selected: document.querySelectorAll('.node.sel').length, nodeRect: r ? [Math.round(r.width), Math.round(r.height)] : null, nodeBorder: cs?.borderTopColor, inspector: !!insp, inspectorControls: ctl.length, nonCanonical: [...new Set(bad)], hOverflow: document.documentElement.scrollWidth > innerWidth + 1, inspOverflow: insp ? insp.scrollWidth > insp.clientWidth + 1 : false, glassAttr: document.documentElement.dataset.glass, motionAttr: document.documentElement.dataset.motion };
    }, NON));
    await page.screenshot({ path: `${dir}/${String(i).padStart(3, '0')}.png` });
    // exercise the inspector controls
    const ex = { switches: 0, selects: 0, steppers: 0, fields: 0 };
    const insp = page.locator('aside.insp');
    for (const sw of await insp.locator('[role=switch]').all()) { await sw.click({ timeout: 1500 }).catch(() => {}); await sw.click({ timeout: 1500 }).catch(() => {}); ex.switches++; }
    const sel = insp.locator('[data-slot=select-trigger]').first();
    if (await sel.count()) { await sel.click({ timeout: 1500 }).catch(() => {}); await page.waitForTimeout(250); rec.selectOptions = await page.locator('[role=option]').count(); await page.screenshot({ path: `${dir}/${String(i).padStart(3, '0')}-select.png` }); await page.keyboard.press('Escape'); ex.selects++; }
    for (const b of await insp.locator('button[aria-label^="Increase"]').all()) { await b.click({ timeout: 1500 }).catch(() => {}); ex.steppers++; break; }
    for (const f of await insp.locator('input[data-slot=input], textarea[data-slot=textarea]').all()) { await f.focus({ timeout: 1500 }).catch(() => {}); ex.fields++; }
    rec.exercised = ex;
    // run the program briefly
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /^Run/ }).first().click({ timeout: 1500 }).catch(() => rec.notes.push('run button not clicked'));
    await page.waitForTimeout(300);
    await page.getByRole('button', { name: /Stop/ }).first().click({ timeout: 1500 }).catch(() => {});
    rec.stillRenders = (await page.locator('.node:not(.preview)').count()) >= 1;
  } catch (err) { rec.ok = false; rec.notes.push(String(err).slice(0, 200)); }
  rec.consoleErrors = errors.slice(e0).filter((x) => !/GL Driver|GPU stall/.test(x));
  if (rec.consoleErrors.length) rec.ok = false;
  if (rec.nodes !== 1 || !rec.selected || !rec.inspector || rec.nonCanonical?.length || rec.hOverflow || rec.inspOverflow) rec.ok = false;
  fs.writeFileSync(`${dir}/${String(i).padStart(3, '0')}.json`, JSON.stringify(rec));
  console.log(i, rec.ok ? 'ok ' : 'FAIL', rec.label, rec.nodes, rec.selected, rec.inspectorControls, JSON.stringify(rec.nonCanonical), rec.consoleErrors.length, rec.notes.join('|'));
}
await browser.close();
