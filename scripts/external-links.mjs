// External link checking for check-links.mjs (#72): HEAD then GET, a timeout, retries with backoff, a pause between
// requests to the same host, a one-day cache, an allowlist for sites that block bots, and "which links are new in
// this PR". Pure helpers take their I/O (fetch, sleep, clock) as arguments so tests need no network.
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';

export const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
export const RETRIES = 2; // attempts after the first
export const HOST_DELAY_MS = 1000;

// Verdicts: ok | dead (definitive: 404, 410, no such host) | unreachable (timeout, 5xx, 429, reset: maybe flaky).
// Only "dead" can fail a PR; "unreachable" is always a warning.
export function classifyStatus(status) {
  if (status < 400) return 'ok';
  if (status === 404 || status === 410) return 'dead';
  return 'unreachable'; // 403 and 401 often mean a bot block; 429 and 5xx are flaky
}

const DEAD_CODES = new Set(['ENOTFOUND', 'ERR_INVALID_URL']);
function classifyError(err) {
  const code = err?.cause?.code ?? err?.code;
  if (DEAD_CODES.has(code)) return { verdict: 'dead', why: `no such host (${code})` };
  return { verdict: 'unreachable', why: err?.name === 'TimeoutError' ? 'timed out' : (err?.cause?.code ?? err?.message ?? 'failed') };
}

// One URL: up to 1 + RETRIES rounds of (HEAD, then GET). A definitive answer stops early.
export async function checkUrl(url, { fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), timeoutMs = 15000, retries = RETRIES } = {}) {
  let last = { verdict: 'unreachable', why: 'not tried' };
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt > 0) await sleep(1000 * 2 ** (attempt - 1));
    for (const method of ['HEAD', 'GET']) {
      try {
        const res = await fetchImpl(url, {
          method,
          redirect: 'follow',
          signal: AbortSignal.timeout(timeoutMs),
          headers: { 'user-agent': 'Mozilla/5.0 (compatible; cxbyte-link-check)' },
        });
        const verdict = classifyStatus(res.status);
        if (verdict === 'ok') return { verdict: 'ok' };
        last = { verdict, why: `HTTP ${res.status}` };
        if (method === 'GET' && verdict === 'dead') return last; // HEAD said 404, GET agreed
      } catch (err) {
        last = classifyError(err);
        if (last.verdict === 'dead') return last;
      }
    }
  }
  return last;
}

// At most one request at a time per host, with a pause between two requests to the same host.
export function hostLimiter(delayMs = HOST_DELAY_MS, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  const tails = new Map(); // host -> promise of the time its last request ended (undefined: none yet)
  return (host, task) => {
    const prev = tails.get(host) ?? Promise.resolve(undefined);
    const run = prev.then(async (lastEnd) => {
      const wait = lastEnd === undefined ? 0 : lastEnd + delayMs - now();
      if (wait > 0) await sleep(wait);
      try {
        return await task();
      } finally {
        endedAt = now();
      }
    });
    let endedAt;
    tails.set(host, run.then(() => endedAt, () => endedAt));
    return run;
  };
}

// Allowlist file: one entry per line; `#` starts a comment. `example.com` matches that host and its subdomains;
// an entry starting with http matches a URL prefix.
export function parseAllowlist(text) {
  return String(text)
    .split('\n')
    .map((l) => l.replace(/#.*/, '').trim())
    .filter(Boolean);
}
export function isAllowed(url, entries) {
  const u = new URL(url);
  return entries.some((e) => (/^https?:\/\//i.test(e) ? url.startsWith(e) : u.hostname === e.toLowerCase() || u.hostname.endsWith(`.${e.toLowerCase()}`)));
}

// Cache: { "<url>": { at: <ms>, verdict, why } }. Only "ok" and "dead" are remembered: an unreachable answer is
// worth asking again next time.
export async function loadCache(file) {
  try {
    const data = JSON.parse(await readFile(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch {
    return {};
  }
}
export async function saveCache(file, cache, now = Date.now()) {
  const fresh = Object.fromEntries(Object.entries(cache).filter(([, v]) => now - v.at < CACHE_TTL_MS));
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(fresh, null, 1) + '\n');
}
export function cached(cache, url, now = Date.now()) {
  const hit = cache[url];
  return hit && now - hit.at < CACHE_TTL_MS ? hit : null;
}

// URLs on the added lines of a unified diff (a link added or changed in the PR).
export function addedUrls(diff) {
  const out = new Set();
  for (const line of String(diff).split('\n')) {
    if (!line.startsWith('+') || line.startsWith('+++')) continue;
    for (const m of line.matchAll(/https?:\/\/[^\s)"'<>\]]+/g)) out.add(m[0].replace(/[.,;:]+$/, '').split('#')[0]);
  }
  return out;
}

// Checks every URL; returns [{ url, page, verdict, why, fromCache }]. A bounded pool of workers, politeness per host.
export async function checkAll(urls, { check = checkUrl, cache = {}, now = Date.now, limit = hostLimiter(), concurrency = 8 } = {}) {
  const queue = [...urls.keys()];
  const results = [];
  await Promise.all(
    Array.from({ length: concurrency }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const hit = cached(cache, url, now());
        if (hit) {
          results.push({ url, page: urls.get(url), verdict: hit.verdict, why: hit.why, fromCache: true });
          continue;
        }
        const r = await limit(new URL(url).hostname, () => check(url));
        if (r.verdict !== 'unreachable') cache[url] = { at: now(), verdict: r.verdict, why: r.why };
        results.push({ url, page: urls.get(url), ...r, fromCache: false });
      }
    }),
  );
  return results.sort((a, b) => a.url.localeCompare(b.url));
}

// Splits results into errors (dead AND new in this PR) and warnings (everything else that is not ok).
export function sortResults(results, { isNew = () => false, allow = [] } = {}) {
  const errors = [];
  const warnings = [];
  const allowed = [];
  for (const r of results) {
    if (r.verdict === 'ok') continue;
    if (isAllowed(r.url, allow)) allowed.push(r);
    else if (r.verdict === 'dead' && isNew(r.url)) errors.push(r);
    else warnings.push(r);
  }
  return { errors, warnings, allowed };
}
