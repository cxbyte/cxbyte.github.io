// Browser check of what a post page adds around its text (#125-#129, epic #46): contents, reading time, copy buttons,
// diagrams that open large, the RSS line. Opens the built posts and case studies in Chromium on a phone screen, uses the
// controls the way a reader does, and makes sure that none of it is in the feeds or the .md versions and that the page
// is whole with JavaScript off. Serves dist/ on a local port; requests to any other address are blocked.
// Needs Playwright's Chromium (`npx playwright install chromium --only-shell`).
// Usage: node scripts/check-article-ui.mjs [dist]
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { staticServer } from './check-lighthouse.mjs';

const dist = path.resolve(process.argv[2] ?? 'dist');
const GH = process.env.GITHUB_ACTIONS === 'true';
const PHONE = { width: 390, height: 844 };
// Traces of the page-only parts that must not leave the page.
const PAGE_ONLY = /· \d+\smin\sread|toc-title|Want the next post\? Subscribe by|code-box|diagram-dialog/;

// Every page right under dir; folders without a page hold images, blog/tags/ is a list.
const pagesIn = async (dir) =>
  (await readdir(path.join(dist, dir), { recursive: true }).catch(() => []))
    .map((f) => f.split(path.sep))
    .filter(([name, file, ...rest]) => file === 'index.html' && rest.length === 0 && name !== 'tags')
    .map(([name]) => `/${dir}/${name}/`)
    .sort();
const posts = await pagesIn('blog');
const cases = await pagesIn('case-studies');
if (posts.length === 0) {
  console.error(`no posts in ${dist}: run npm run build first`);
  process.exit(2);
}

const failures = [];
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    failures.push(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  }
};

// Copy buttons: one per code block, and each copies exactly its code.
async function checkCopy(page) {
  const blocks = page.locator('article.prose pre');
  const n = await blocks.count();
  assert.equal(await page.locator('.copy').count(), n, 'one Copy button per code block');
  for (let i = 0; i < n; i++) {
    const button = page.locator('.code-box').nth(i).locator('.copy');
    await button.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction((el) => el.textContent === 'Copied', await button.elementHandle());
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await blocks.nth(i).locator('code').textContent(), `code block ${i + 1} is copied as it is`);
    assert.equal(await page.locator('article.prose > [role="status"]').textContent(), 'Copied', 'a screen reader hears the result');
    const [b, code] = [await button.boundingBox(), await blocks.nth(i).locator('code').boundingBox()];
    assert.ok(b.y + b.height <= code.y, `the button covers code block ${i + 1}`);
  }
  return n;
}

// Diagrams: visible, open by tap and from the keyboard, close three ways, focus returns.
async function checkDiagrams(page) {
  const buttons = page.locator('.diagram');
  const n = await buttons.count();
  assert.equal(n, await page.locator('article.prose img[src$=".svg"]').count(), 'every diagram opens');
  const dialog = page.locator('.diagram-dialog');
  for (let i = 0; i < n; i++) {
    const button = buttons.nth(i);
    const small = await button.locator('img').boundingBox();
    assert.ok(small && small.width > 300, `diagram ${i + 1} is visible on the page (width ${small?.width})`);
    const closers = [() => page.keyboard.press('Escape'), () => page.getByRole('button', { name: 'Close' }).click(), () => page.mouse.click(2, 2)];
    for (const [k, close] of closers.entries()) {
      if (k === 0) await button.locator('img').click();
      else {
        await button.focus();
        await page.keyboard.press('Enter');
      }
      assert.ok(await dialog.isVisible(), `diagram ${i + 1} opens`);
      const large = await dialog.locator('img').boundingBox();
      assert.ok(large.width > small.width * 2, `diagram ${i + 1} opens larger (${small.width} -> ${large.width} px)`);
      assert.equal(await dialog.locator('img').getAttribute('alt'), await button.locator('img').getAttribute('alt'));
      await close();
      assert.ok(!(await dialog.isVisible()), `diagram ${i + 1} closes, way ${k + 1}`);
      assert.ok(await button.evaluate((el) => el === document.activeElement), 'focus goes back to the diagram');
    }
  }
  return n;
}

const { chromium } = await import('playwright');
const server = staticServer(dist);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const total = { copy: 0, diagrams: 0, toc: 0 };
try {
  const open = async (opts) => {
    const context = await browser.newContext({ viewport: PHONE, ...opts });
    context.setDefaultTimeout(5000);
    await context.route('**/*', (route) => (route.request().url().startsWith(base + '/') ? route.continue() : route.abort()));
    return context.newPage();
  };
  const page = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    window.__shift = 0;
    new PerformanceObserver((l) => l.getEntries().forEach((e) => (window.__shift += e.value))).observe({ type: 'layout-shift', buffered: true });
  });
  const plain = await open({ javaScriptEnabled: false });

  for (const p of [...posts, ...cases]) {
    errors.length = 0;
    await page.goto(base + p);
    await step(`${p} copy`, async () => (total.copy += await checkCopy(page)));
    await step(`${p} diagrams`, async () => (total.diagrams += await checkDiagrams(page)));
    await step(`${p} script`, async () => {
      assert.deepEqual(errors, []);
      assert.ok((await page.evaluate(() => window.__shift)) < 0.01, 'the page jumps while it loads');
    });
    await plain.goto(base + p);
    await step(`${p} without JavaScript`, async () => {
      assert.equal(await plain.locator('.copy, .diagram').count(), 0, 'no dead buttons');
      for (const img of await plain.locator('article.prose img').all()) assert.ok((await img.boundingBox())?.width > 300, 'diagrams are visible');
      if (!posts.includes(p)) return;
      assert.match(await plain.locator('article.prose > p.mono').first().textContent(), /· \d+\smin\sread\s*$/);
      assert.deepEqual(await plain.locator('.subscribe a').evaluateAll((a) => a.map((x) => x.getAttribute('href'))), ['/rss.xml', '/feed.json']);
      const links = await plain.locator('.toc a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
      if (links.length) {
        total.toc += 1;
        assert.deepEqual(links, await plain.locator('article.prose > h2').evaluateAll((h) => h.map((x) => `#${x.id}`)), 'contents list every ## heading in order');
      }
    });
  }
} finally {
  await browser.close();
  server.close();
}

for (const f of ['rss.xml', 'feed.json', ...posts.map((p) => `${p.slice(1, -1)}.md`)]) {
  await step(f, async () => {
    const hit = (await readFile(path.join(dist, f), 'utf8')).match(PAGE_ONLY);
    assert.ok(!hit, `"${hit?.[0]}" belongs to the page only`);
  });
}

for (const f of failures) console.log(`${GH ? '::error::Article page: ' : 'error: '}${f}`);
if (failures.length) {
  console.error(`\narticle pages failed: ${failures.length} problem(s)`);
  process.exit(1);
}
console.log(`article pages ok: ${posts.length} posts, ${cases.length} case studies; ${total.copy} copy buttons, ${total.diagrams} diagrams, ${total.toc} tables of contents`);
