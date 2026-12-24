// Visual check, step 1 (cxbyte/cxbyte.github.io#87, epic #86): full-page screenshots of the key pages of a built
// site, in light and dark (prefers-color-scheme) on a phone and a desktop width, animations off. The page list,
// widths and schemes live in scripts/visual-pages.json. Serves dist/ on a local port (the same server as the
// Lighthouse check); every request that is not to that port is blocked, so nothing external is loaded or called.
// Needs Playwright's Chromium (`npx playwright install chromium --only-shell`); CI installs it (.github/workflows/visual.yml).
//
// Usage:
//   node scripts/check-visual.mjs [dist] [--out DIR] [--allow-missing]
//                                         screenshots into DIR (default .visual/screenshots); a page that does not
//                                         answer 200 fails the run, or with --allow-missing is skipped (used for the
//                                         master side of the compare, which may lack a page the PR adds)
//   node scripts/check-visual.mjs --same DIR_A DIR_B   exit 1 unless both folders hold byte-identical PNGs
//   node scripts/check-visual.mjs --compare BASE HEAD [--diff DIR] [--summary FILE] [--accept-changes]
//                                         compare two runs with pixelmatch (#88, scripts/visual-compare.mjs): exit 1
//                                         when a page changed, writes <name>.diff.png and index.html (master, PR and
//                                         diff side by side) into DIR (default .visual/diff); with --summary, appends
//                                         a Markdown table of the pages that differ to FILE (#89, the job summary);
//                                         with --accept-changes a changed page is reported the same way but does not
//                                         fail (#90; CI passes it only for a PR with the label `visual-change`)
// One PNG per shot, named <page>-<viewport>-<scheme>.png.
import { appendFile, readFile, readdir, mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { staticServer } from './check-lighthouse.mjs';
import { DEFAULT_COMPARE, compareDirs, compareGalleryHtml, failed, reportLines, summaryMarkdown, validateCompare } from './visual-compare.mjs';

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SCHEMES = ['light', 'dark'];

export function validateConfig(c) {
  const errors = [];
  const names = (list) => (Array.isArray(list) ? list.map((x) => x?.name) : []);
  const dup = (list) => names(list).filter((n, i, a) => a.indexOf(n) !== i);
  if (!Array.isArray(c?.pages) || c.pages.length === 0) errors.push('pages must be a non-empty list');
  else {
    for (const p of c.pages) {
      if (!NAME.test(p?.name ?? '')) errors.push(`page name ${JSON.stringify(p?.name)} must be kebab-case`);
      if (typeof p?.path !== 'string' || !p.path.startsWith('/') || p.path.startsWith('//')) errors.push(`page ${p?.name}: path must be a site path starting with /`);
    }
    if (dup(c.pages).length) errors.push(`duplicate page names: ${[...new Set(dup(c.pages))].join(', ')}`);
  }
  if (!Array.isArray(c?.viewports) || c.viewports.length === 0) errors.push('viewports must be a non-empty list');
  else {
    for (const v of c.viewports) {
      if (!NAME.test(v?.name ?? '')) errors.push(`viewport name ${JSON.stringify(v?.name)} must be kebab-case`);
      if (![v?.width, v?.height].every((n) => Number.isInteger(n) && n >= 200 && n <= 4000)) errors.push(`viewport ${v?.name}: width and height must be integers from 200 to 4000`);
    }
    if (dup(c.viewports).length) errors.push(`duplicate viewport names: ${[...new Set(dup(c.viewports))].join(', ')}`);
  }
  if (!Array.isArray(c?.colorSchemes) || c.colorSchemes.length === 0 || c.colorSchemes.some((s) => !SCHEMES.includes(s)) || new Set(c.colorSchemes).size !== c.colorSchemes.length) {
    errors.push('colorSchemes must list light and/or dark, each once');
  }
  errors.push(...validateCompare(c?.compare));
  return errors;
}

// Every screenshot to take, in a fixed order: [{ page, path, viewport: {name,width,height}, scheme, file }].
export function shotList(c) {
  const shots = [];
  for (const viewport of c.viewports) {
    for (const scheme of c.colorSchemes) {
      for (const p of c.pages) shots.push({ page: p.name, path: p.path, viewport, scheme, file: `${p.name}-${viewport.name}-${scheme}.png` });
    }
  }
  return shots;
}

// Byte comparison of two screenshot folders: { same, differ, onlyA, onlyB } (PNG file names).
export async function compareExact(dirA, dirB) {
  const pngs = async (d) => (await readdir(d)).filter((f) => f.endsWith('.png')).sort();
  const [a, b] = await Promise.all([pngs(dirA), pngs(dirB)]);
  const r = { same: [], differ: [], onlyA: a.filter((f) => !b.includes(f)), onlyB: b.filter((f) => !a.includes(f)) };
  for (const f of a.filter((f) => b.includes(f))) {
    const [x, y] = await Promise.all([readFile(path.join(dirA, f)), readFile(path.join(dirB, f))]);
    (x.equals(y) ? r.same : r.differ).push(f);
  }
  return r;
}

// A plain gallery page next to the PNGs, so the downloaded artifact can be browsed in any browser.
export function galleryHtml(shots) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const items = shots.map((s) => `<figure><figcaption>${esc(s.path)} · ${esc(s.viewport.name)} ${s.viewport.width}px · ${esc(s.scheme)}</figcaption><a href="${esc(s.file)}"><img src="${esc(s.file)}" alt="${esc(`${s.path}, ${s.viewport.name}, ${s.scheme}`)}" loading="lazy"></a></figure>`);
  return `<!doctype html><meta charset="utf-8"><title>cxbyte.com screenshots</title>
<style>body{font:14px system-ui,sans-serif;margin:16px}main{display:flex;flex-wrap:wrap;gap:16px;align-items:flex-start}figure{margin:0}img{width:240px;border:1px solid #ccc;display:block}figcaption{margin-bottom:4px}</style>
<h1>cxbyte.com screenshots</h1><main>${items.join('\n')}</main>\n`;
}

async function capture(dist, out, config, { allowMissing = false } = {}) {
  let chromium;
  try {
    ({ chromium } = await import('playwright'));
  } catch {
    console.error('Playwright is not installed: run npm ci');
    process.exit(2);
  }
  const server = staticServer(dist);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const shots = shotList(config);
  const failures = [];
  const taken = [];
  // Clear only earlier screenshots and the gallery, never the folder itself.
  await mkdir(out, { recursive: true });
  for (const f of await readdir(out)) if (f.endsWith('.png') || f === 'index.html') await rm(path.join(out, f));
  let browser;
  try {
    browser = await chromium.launch();
  } catch (e) {
    server.close();
    console.error(`Chromium for Playwright did not start: run npx playwright install chromium --only-shell\n${e.message.split('\n')[0]}`);
    process.exit(2);
  }
  try {
    for (const viewport of config.viewports) {
      for (const scheme of config.colorSchemes) {
        const context = await browser.newContext({
          viewport: { width: viewport.width, height: viewport.height },
          deviceScaleFactor: 1,
          colorScheme: scheme,
          reducedMotion: 'reduce',
          locale: 'en-US',
          timezoneId: 'America/Los_Angeles',
        });
        // Only the local server: no fonts, scripts or images from elsewhere, so a run is offline and repeatable.
        await context.route('**/*', (route) => (route.request().url().startsWith(base + '/') ? route.continue() : route.abort()));
        const page = await context.newPage();
        for (const s of shots.filter((x) => x.viewport === viewport && x.scheme === scheme)) {
          const res = await page.goto(base + s.path, { waitUntil: 'networkidle' });
          if (!res || res.status() !== 200) {
            const why = `${s.path}: HTTP ${res?.status() ?? 'no response'}`;
            if (allowMissing) console.log(`skip ${s.file} (${why})`);
            else failures.push(why);
            continue;
          }
          await page.evaluate(async () => {
            for (const img of document.images) img.loading = 'eager';
            await Promise.all([...document.images].map((img) => (img.complete ? null : new Promise((r) => { img.onload = img.onerror = r; }))));
            await document.fonts.ready;
          });
          await page.screenshot({ path: path.join(out, s.file), fullPage: true, animations: 'disabled', caret: 'hide', scale: 'css' });
          taken.push(s);
          console.log(`ok   ${s.file}`);
        }
        await context.close();
      }
    }
  } finally {
    await browser.close();
    server.close();
  }
  await writeFile(path.join(out, 'index.html'), galleryHtml(taken));
  if (failures.length) {
    for (const f of failures) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::error::Visual check: ${f}` : `error: ${f}`);
    process.exit(1);
  }
  console.log(`visual ok: ${taken.length} of ${shots.length} screenshots in ${out}`);
}

async function loadConfig() {
  const config = JSON.parse(await readFile(new URL('./visual-pages.json', import.meta.url), 'utf8'));
  const bad = validateConfig(config);
  if (bad.length) {
    console.error('visual-pages.json: ' + bad.join('; '));
    process.exit(2);
  }
  return config;
}

// Takes "--name VALUE" out of args: undefined when absent, null when the value is missing.
function option(args, name) {
  const at = args.indexOf(name);
  if (at < 0) return undefined;
  const value = args[at + 1];
  args.splice(at, 2);
  return value && !value.startsWith('-') ? value : null;
}

async function compare(args) {
  const diffOpt = option(args, '--diff');
  const summary = option(args, '--summary');
  const acceptAt = args.indexOf('--accept-changes');
  const accept = acceptAt >= 0;
  if (accept) args.splice(acceptAt, 1);
  const diffDir = diffOpt === undefined ? '.visual/diff' : diffOpt;
  if (args.length !== 3 || !diffDir || summary === null) {
    console.error('usage: check-visual.mjs --compare BASE_DIR HEAD_DIR [--diff DIR] [--summary FILE] [--accept-changes]');
    process.exit(2);
  }
  const opts = (await loadConfig()).compare ?? DEFAULT_COMPARE;
  const diffAbs = path.resolve(diffDir);
  const results = await compareDirs(args[1], args[2], opts, diffAbs);
  const rel = (d) => path.relative(diffAbs, path.resolve(d)).split(path.sep).join('/');
  await writeFile(path.join(diffAbs, 'index.html'), compareGalleryHtml(results, rel(args[1]), rel(args[2])));
  if (summary) await appendFile(summary, summaryMarkdown(results, opts, accept));
  for (const line of reportLines(results)) console.log(line);
  const bad = failed(results);
  const gh = process.env.GITHUB_ACTIONS === 'true';
  for (const r of bad) if (gh) console.log(accept ? `::warning::Visual change, accepted by the label: ${r.file}` : `::error::Visual change: ${r.file}`);
  const count = (s) => results.filter((r) => r.status === s).length;
  console.log(`\nvisual compare: ${count('same')} same, ${count('noise')} within ${(opts.maxDiffRatio * 100).toFixed(2)}%, ${bad.length} changed, ${count('added')} added, ${count('removed')} removed`);
  if (bad.length && !accept) process.exit(1);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === '--compare') return compare(args);
  if (args[0] === '--same') {
    if (args.length !== 3) {
      console.error('usage: check-visual.mjs --same DIR_A DIR_B');
      process.exit(2);
    }
    const r = await compareExact(args[1], args[2]);
    const bad = [...r.differ.map((f) => `${f} differs`), ...r.onlyA.map((f) => `${f} only in ${args[1]}`), ...r.onlyB.map((f) => `${f} only in ${args[2]}`)];
    if (r.same.length === 0 && bad.length === 0) bad.push('no screenshots to compare');
    if (bad.length) {
      for (const b of bad) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::error::Screenshots not repeatable: ${b}` : `error: ${b}`);
      process.exit(1);
    }
    console.log(`repeatable: ${r.same.length} screenshots byte-identical`);
    return;
  }
  const allowAt = args.indexOf('--allow-missing');
  if (allowAt >= 0) args.splice(allowAt, 1);
  const outAt = args.indexOf('--out');
  const outArg = outAt >= 0 ? args[outAt + 1] : '.visual/screenshots';
  if (!outArg || outArg.startsWith('-')) {
    console.error('usage: check-visual.mjs [dist] [--out DIR] [--allow-missing]');
    process.exit(2);
  }
  const out = path.resolve(outArg);
  if (outAt >= 0) args.splice(outAt, 2);
  const dist = path.resolve(args[0] ?? 'dist');
  if (out === dist || out.startsWith(dist + path.sep)) {
    console.error('--out must be outside the built site');
    process.exit(2);
  }
  await capture(dist, out, await loadConfig(), { allowMissing: allowAt >= 0 });
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
