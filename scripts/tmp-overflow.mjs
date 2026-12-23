// TEMPORARY (removed before merge): print pages wider than the viewport, at 390 and 1280 px.
import { readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';
import { staticServer } from './check-lighthouse.mjs';
const dist = path.resolve(process.argv[2]);
const pages = [];
async function walk(d, rel) {
  for (const f of await readdir(d)) {
    const p = path.join(d, f);
    if ((await stat(p)).isDirectory()) await walk(p, `${rel}${f}/`);
    else if (f === 'index.html') pages.push(rel);
  }
}
await walk(dist, '/');
const server = staticServer(dist);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
let wide = 0;
for (const width of [390, 1280]) {
  const ctx = await browser.newContext({ viewport: { width, height: 800 } });
  await ctx.route('**/*', (r) => (r.request().url().startsWith(base + '/') ? r.continue() : r.abort()));
  const page = await ctx.newPage();
  for (const p of pages) {
    await page.goto(base + p, { waitUntil: 'networkidle' });
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > width) { wide++; console.log(`WIDE ${width}px ${p}: ${sw}px`); }
  }
  await ctx.close();
}
console.log(`overflow scan ${dist}: ${pages.length} pages x 2 widths, ${wide} wider than the viewport`);
await browser.close();
server.close();
