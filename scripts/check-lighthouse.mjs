// Lighthouse budget for the built site (cxbyte/cxbyte.github.io#26): speed and accessibility must not regress.
// Serves dist/ on a local port, runs Lighthouse (mobile preset, performance and accessibility only) several times
// per page in scripts/lighthouse-budget.json and compares the MEDIAN score with the thresholds, which sit a little
// under today's scores (performance 1.00, accessibility 0.94-0.95). Needs Chrome (CHROME_PATH, or found by
// Lighthouse); ubuntu runners have it. Nothing is uploaded: Lighthouse runs locally, no external service.
// Usage: node scripts/check-lighthouse.mjs [dist]
import { createServer } from 'node:http';
import { execFile } from 'node:child_process';
import { readFile, stat, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff': 'font/woff', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' };

export function median(values) {
  const v = [...values].sort((a, b) => a - b);
  const m = Math.floor(v.length / 2);
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
}

export function validateBudget(b) {
  const errors = [];
  if (!/^\d+\.\d+\.\d+$/.test(b?.lighthouse ?? '')) errors.push('lighthouse must be a pinned version like 13.9.1');
  if (!Number.isInteger(b?.runs) || b.runs < 1 || b.runs > 7) errors.push('runs must be an integer from 1 to 7');
  if (!Array.isArray(b?.urls) || b.urls.length === 0 || b.urls.some((u) => typeof u !== 'string' || !u.startsWith('/'))) errors.push('urls must be a non-empty list of site paths starting with /');
  const t = b?.thresholds ?? {};
  if (!['performance', 'accessibility'].every((k) => typeof t[k] === 'number' && t[k] > 0 && t[k] <= 1)) errors.push('thresholds needs performance and accessibility, each above 0 and at most 1');
  return errors;
}

// scores: { "/path": { performance: [..runs], accessibility: [..runs] } } -> { rows, failures }
export function assess(scores, thresholds) {
  const rows = [];
  const failures = [];
  for (const [url, cats] of Object.entries(scores)) {
    for (const [cat, min] of Object.entries(thresholds)) {
      const runs = cats[cat] ?? [];
      if (runs.length === 0 || runs.some((s) => typeof s !== 'number')) {
        failures.push(`${url}: no ${cat} score from Lighthouse`);
        continue;
      }
      const score = median(runs);
      rows.push({ url, cat, score, min });
      if (score < min) failures.push(`${url}: ${cat} ${score.toFixed(2)} is below the budget ${min.toFixed(2)} (runs: ${runs.join(', ')})`);
    }
  }
  return { rows, failures };
}

// A small static file server for dist/ (no directory listing, nothing outside the root).
export function staticServer(root) {
  return createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      let file = path.join(root, p);
      if (!file.startsWith(root + path.sep) && file !== root) throw Object.assign(new Error('outside'), { code: 'EOUT' });
      if ((await stat(file).catch(() => null))?.isDirectory()) file = path.join(file, 'index.html');
      const body = await readFile(file);
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' });
      res.end(body);
    } catch (e) {
      res.writeHead(e.code === 'EOUT' ? 403 : 404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
}

async function lighthouse(version, url, outDir, i) {
  const out = path.join(outDir, `r${i}.json`);
  await run('npx', ['--yes', `lighthouse@${version}`, url, '--only-categories=performance,accessibility', '--output=json', `--output-path=${out}`, '--quiet', '--chrome-flags=--headless=new --no-sandbox'], { maxBuffer: 64 * 1024 * 1024, timeout: 180000 });
  const r = JSON.parse(await readFile(out, 'utf8'));
  return { performance: r.categories.performance?.score, accessibility: r.categories.accessibility?.score };
}

async function main() {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const budget = JSON.parse(await readFile(new URL('./lighthouse-budget.json', import.meta.url), 'utf8'));
  const bad = validateBudget(budget);
  if (bad.length) {
    console.error('lighthouse-budget.json: ' + bad.join('; '));
    process.exit(2);
  }
  const server = staticServer(dist);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tmp = await mkdtemp(path.join(tmpdir(), 'lh-'));
  const scores = {};
  try {
    for (const url of budget.urls) {
      scores[url] = { performance: [], accessibility: [] };
      for (let i = 0; i < budget.runs; i++) {
        const s = await lighthouse(budget.lighthouse, base + url, tmp, `${scores[url].performance.length}-${i}`);
        scores[url].performance.push(s.performance);
        scores[url].accessibility.push(s.accessibility);
      }
    }
  } finally {
    server.close();
    await rm(tmp, { recursive: true, force: true });
  }
  const { rows, failures } = assess(scores, budget.thresholds);
  for (const r of rows) console.log(`${r.score >= r.min ? 'ok  ' : 'FAIL'} ${r.url} ${r.cat} ${r.score.toFixed(2)} (budget ${r.min.toFixed(2)})`);
  if (failures.length) {
    for (const f of failures) console.log(process.env.GITHUB_ACTIONS === 'true' ? `::error::Lighthouse: ${f}` : `error: ${f}`);
    console.error(`\nLighthouse budget failed: ${failures.length} problem(s)`);
    process.exit(1);
  }
  console.log(`lighthouse ok: ${budget.urls.length} pages, median of ${budget.runs} runs`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
