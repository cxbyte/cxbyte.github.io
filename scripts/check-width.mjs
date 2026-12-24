// Phone width check (cxbyte/cxbyte.github.io#130, epic #86): opens every page of a built site in Chromium at phone
// widths and fails when a page is wider than the screen, so that it scrolls sideways (as in #107). The visual check
// can't see that: it opens a few pages and only compares them with master. Serves dist/ on a local port; requests to
// any other address are blocked. A long line inside a code block or a table scrolls in its own box and is fine.
// First it opens a page that is too wide on purpose and stops if that is not caught.
// Needs Playwright's Chromium (`npx playwright install chromium --only-shell`).
// Usage: node scripts/check-width.mjs [dist]
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { staticServer } from './check-lighthouse.mjs';

// 320 px is the narrowest screen WCAG asks a page to fit (1.4.10 Reflow), 390 px the phone of the visual check.
export const WIDTHS = [320, 390];

// Files of dist/ -> site paths: blog/index.html is /blog/, 404.html stays /404.html.
export function sitePaths(files) {
  return files
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => f.endsWith('.html'))
    .map((f) => '/' + f.replace(/(^|\/)index\.html$/, '$1'))
    .sort();
}

export function problemLine({ path: p, width, pageWidth, culprits }) {
  const who = culprits.length ? `: ${culprits.map((c) => `<${c.tag}> "${c.text}" ends at ${c.right} px`).join('; ')}` : '';
  return `${p} is ${pageWidth} px wide on a ${width} px screen${who}`;
}

// Runs in the page. The culprits are the innermost elements that stick out and are not inside a box that scrolls or clips.
export function measure() {
  const width = document.documentElement.clientWidth;
  const pageWidth = document.documentElement.scrollWidth;
  if (pageWidth <= width) return { pageWidth, culprits: [] };
  const boxed = (el) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== 'visible') return true;
    return false;
  };
  const out = [...document.body.querySelectorAll('*')].filter((el) => el.getBoundingClientRect().right > width + 0.5 && !boxed(el));
  const inner = out.filter((el) => !out.some((o) => o !== el && el.contains(o)));
  const culprits = inner.slice(0, 3).map((el) => ({
    tag: el.tagName.toLowerCase(),
    text: (el.textContent || el.getAttribute('alt') || '').trim().replace(/\s+/g, ' ').slice(0, 60),
    right: Math.ceil(el.getBoundingClientRect().right),
  }));
  return { pageWidth, culprits };
}

async function main() {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const paths = sitePaths(await readdir(dist, { recursive: true }).catch(() => []));
  if (paths.length === 0) {
    console.error(`no pages in ${dist}: run npm run build first`);
    process.exit(2);
  }
  const { chromium } = await import('playwright');
  const server = staticServer(dist);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const problems = [];
  const browser = await chromium.launch();
  try {
    for (const width of WIDTHS) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.route('**/*', (route) => (route.request().url().startsWith(base + '/') ? route.continue() : route.abort()));
      const page = await context.newPage();
      await page.setContent(`<body style="margin:0"><p>fits</p><code>${'x'.repeat(400)}</code></body>`);
      const probe = await page.evaluate(measure);
      if (probe.pageWidth <= width || probe.culprits[0]?.tag !== 'code') throw new Error(`the page made too wide on purpose was not caught at ${width} px`);
      for (const p of paths) {
        const res = await page.goto(base + encodeURI(p), { waitUntil: 'load' });
        if (res?.status() !== 200) throw new Error(`${p}: HTTP ${res?.status()}`);
        const r = await page.evaluate(measure);
        if (r.pageWidth > width) problems.push({ path: p, width, ...r });
      }
      await context.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
  for (const p of problems) console.log(`${process.env.GITHUB_ACTIONS === 'true' ? '::error::Page width: ' : 'error: '}${problemLine(p)}`);
  if (problems.length) {
    console.error(`\npage width failed: ${problems.length} problem(s)`);
    process.exit(1);
  }
  console.log(`page width ok: ${paths.length} pages fit ${WIDTHS.join(' and ')} px`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
