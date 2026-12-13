import { open } from './lib.mjs';
const { browser, page, errors } = await open();
await page.screenshot({ path: '.qa/shots/p-welcome.png' });
console.log(await page.evaluate(() => document.querySelector('.wl-cta')?.outerHTML.slice(0, 400)));
console.log(errors.slice(0, 8).join('\n'));
await browser.close();
