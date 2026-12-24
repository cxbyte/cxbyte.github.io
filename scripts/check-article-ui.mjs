// Browser check of what a post page adds around its text (#125-#129, epic #46): contents, reading time, copy buttons,
// diagrams that open large, the RSS line. Opens the built posts and case studies in Chromium on a phone screen, uses the
// controls the way a reader does, and makes sure that none of it is in the feeds or the .md versions and that the page
// is whole with JavaScript off. Serves dist/ on a local port; requests to any other address are blocked.
// Needs Playwright's Chromium (`npx playwright install chromium --only-shell`).
// Usage: node scripts/check-article-ui.mjs [dist]
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { readingMinutes, tocEntries } from '../src/lib/reading.mjs';
import { staticServer } from './check-lighthouse.mjs';

const dist = path.resolve(process.argv[2] ?? 'dist');
const GH = process.env.GITHUB_ACTIONS === 'true';
const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true };
// Traces of the page-only parts that must not leave the page (quotes are escaped in JSON and XML).
const PAGE_ONLY = /· \d+\u00a0min\u00a0read|id=\S{0,6}toc-title|Want the next post\? Subscribe by/;

// Every page under dir but the list itself; folders without a page hold images, blog/tags/ is lists.
const pagesIn = async (dir) =>
  (await readdir(path.join(dist, dir), { recursive: true }).catch(() => []))
    .map((f) => `/${dir}/${f.split(path.sep).join('/')}`)
    .filter((f) => f.endsWith('/index.html') && f !== `/${dir}/index.html` && !f.startsWith('/blog/tags/'))
    .map((f) => f.slice(0, -'index.html'.length))
    .sort();
const posts = await pagesIn('blog');
const cases = await pagesIn('case-studies');
if (posts.length === 0) {
  console.error(`no posts in ${dist}: run npm run build first`);
  process.exit(2);
}
// The rendered text of each post, as the JSON Feed carries it.
const textOf = new Map(JSON.parse(await readFile(path.join(dist, 'feed.json'), 'utf8')).items.map((x) => [new URL(x.url).pathname, x.content_html]));

const failures = [];
const step = async (name, fn) => {
  try {
    await fn();
  } catch (e) {
    failures.push(`${name}: ${e.message.split('\n').slice(0, 3).join(' ')}`);
  }
};

// Copy buttons: one per code block, and each copies exactly its code. Tap and keyboard take turns.
async function checkCopy(page) {
  const blocks = page.locator('article.prose pre');
  const n = await blocks.count();
  assert.equal(await page.locator('.copy').count(), n, 'one Copy button per code block');
  for (let i = 0; i < n; i++) {
    const button = page.locator('.code-box').nth(i).locator('.copy');
    if (i % 2 === 0) await button.tap();
    else {
      await button.focus();
      await page.keyboard.press('Enter');
    }
    await page.waitForFunction((el) => el.textContent === 'Copied', await button.elementHandle());
    await page.waitForFunction(() => document.querySelector('article.prose > [role="status"]').textContent === 'Copied');
    assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await blocks.nth(i).locator('code').textContent(), `code block ${i + 1} is copied as it is`);
    const [b, code] = [await button.boundingBox(), await blocks.nth(i).locator('code').boundingBox()];
    assert.ok(b.y + b.height <= code.y, `the button covers code block ${i + 1}`);
  }
  return n;
}

// Diagrams (SVG images that are not links): as wide as without the script, open by tap and from the keyboard, close
// three ways, focus returns. A tap next to the Close button, inside the dialog, closes nothing.
async function checkDiagrams(page, widths) {
  assert.deepEqual(await imageWidths(page), widths, 'images are as wide as without JavaScript');
  const buttons = page.locator('.diagram');
  const n = await buttons.count();
  assert.equal(n, await page.locator('article.prose img[src$=".svg"]:not(a img)').count(), 'every diagram opens');
  const dialog = page.locator('.diagram-dialog');
  for (let i = 0; i < n; i++) {
    const button = buttons.nth(i);
    const small = await button.locator('img').boundingBox();
    const closers = [() => page.keyboard.press('Escape'), () => page.getByRole('button', { name: 'Close' }).tap(), () => page.touchscreen.tap(2, 2)];
    for (const [k, close] of closers.entries()) {
      if (k === 0) await button.locator('img').tap();
      else {
        await button.focus();
        await page.keyboard.press('Enter');
      }
      assert.ok(await dialog.isVisible(), `diagram ${i + 1} opens`);
      const large = await dialog.locator('img').boundingBox();
      assert.ok(large.width > small.width * 2, `diagram ${i + 1} opens larger (${small.width} -> ${large.width} px)`);
      assert.equal(await dialog.locator('img').getAttribute('alt'), await button.locator('img').getAttribute('alt'));
      const box = await dialog.boundingBox();
      await page.touchscreen.tap(box.x + 20, box.y + 20);
      assert.ok(await dialog.isVisible(), 'a tap inside the dialog, next to Close, leaves it open');
      await close();
      assert.ok(!(await dialog.isVisible()), `diagram ${i + 1} closes, way ${k + 1}`);
      await page.waitForFunction((el) => el === document.activeElement, await button.elementHandle()); // focus goes back
    }
  }
  return n;
}

const imageWidths = (page) => page.locator('article.prose img').evaluateAll((l) => l.map((x) => Math.round(x.getBoundingClientRect().width)));

// Contents and reading time: what src/lib/reading.mjs gives for the text of the post, and a contents link goes to its heading.
async function checkContents(page, p) {
  const html = textOf.get(p);
  assert.ok(html, 'the post is in feed.json');
  const minutes = (await page.locator('article.prose > p.mono').first().textContent()).match(/· (\d+)\smin\sread\s*$/)?.[1];
  assert.equal(Number(minutes), readingMinutes(html), 'reading time');
  const h2 = await page.locator('article.prose h2').evaluateAll((l) => l.map((x) => ({ depth: 2, slug: x.id, text: x.textContent })));
  const links = page.locator('.toc a');
  const want = tocEntries(html, h2);
  assert.deepEqual(await links.evaluateAll((l) => l.map((a) => [a.getAttribute('href'), a.textContent])), want.map((h) => [`#${h.slug}`, h.text]), 'contents');
  if (want.length === 0) return 0;
  await links.nth(1).tap();
  const top = await page.locator(`[id="${want[1].slug}"]`).evaluate((el) => el.getBoundingClientRect().top);
  assert.ok(top >= -1 && top < 200, `a contents link goes to its heading (it is at ${top} px)`);
  return 1;
}

const { chromium } = await import('playwright');
const server = staticServer(dist);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const total = { copy: 0, diagrams: 0, toc: 0 };
try {
  const open = async (opts) => {
    const context = await browser.newContext({ ...PHONE, ...opts });
    context.setDefaultTimeout(5000);
    await context.route('**/*', (route) => (route.request().url().startsWith(base + '/') ? route.continue() : route.abort()));
    return context.newPage();
  };
  const page = await open({ permissions: ['clipboard-read', 'clipboard-write'] });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const plain = await open({ javaScriptEnabled: false });

  for (const p of [...posts, ...cases]) {
    errors.length = 0;
    await plain.goto(base + p);
    await page.goto(base + p);
    const widths = await imageWidths(plain);
    await step(`${p} without JavaScript`, async () => {
      assert.equal(await plain.locator('.copy, .diagram').count(), 0, 'no dead buttons');
      assert.ok(widths.every((w) => w > 0), 'images are visible');
      if (posts.includes(p)) assert.deepEqual(await plain.locator('.subscribe a').evaluateAll((a) => a.map((x) => x.getAttribute('href'))), ['/rss.xml', '/feed.json']);
    });
    if (posts.includes(p)) await step(`${p} contents and reading time`, async () => (total.toc += await checkContents(page, p)));
    await step(`${p} copy`, async () => (total.copy += await checkCopy(page)));
    await step(`${p} diagrams`, async () => (total.diagrams += await checkDiagrams(page, widths)));
    await step(`${p} script`, async () => {
      assert.deepEqual(errors, []);
      // Put the plain elements back: the height must not change, or the page would jump when the script runs.
      const [withTools, without] = await page.evaluate(() => {
        const height = () => document.documentElement.scrollHeight;
        const before = height();
        for (const el of document.querySelectorAll('.code-box, .diagram')) el.replaceWith(el.querySelector('pre, img'));
        return [before, height()];
      });
      assert.ok(Math.abs(withTools - without) <= 1, `the script changes the height of the page from ${without} to ${withTools} px`);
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
