import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { addedUrls, cached, checkAll, checkUrl, classifyStatus, hostLimiter, isAllowed, loadCache, parseAllowlist, saveCache, sortResults, CACHE_TTL_MS } from './external-links.mjs';

const res = (status) => ({ status });
const noSleep = async () => {};
// A fetch that answers from a script of [status | Error] in order; the last answer repeats.
function scripted(...answers) {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(opts.method);
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a instanceof Error) throw a;
    return res(a);
  };
  return { fetchImpl, calls };
}

test('status classes: ok, dead only for 404/410, the rest is unreachable', () => {
  assert.equal(classifyStatus(200), 'ok');
  assert.equal(classifyStatus(301 - 1), 'ok');
  assert.equal(classifyStatus(404), 'dead');
  assert.equal(classifyStatus(410), 'dead');
  for (const s of [401, 403, 429, 500, 503]) assert.equal(classifyStatus(s), 'unreachable', String(s));
});

test('HEAD refused but GET fine counts as ok', async () => {
  const { fetchImpl, calls } = scripted(405, 200);
  assert.deepEqual(await checkUrl('https://a.example/x', { fetchImpl, sleep: noSleep }), { verdict: 'ok' });
  assert.deepEqual(calls, ['HEAD', 'GET']);
});

test('a dead link (404 on HEAD and GET) is dead at once, without retries', async () => {
  const { fetchImpl, calls } = scripted(404);
  const r = await checkUrl('https://a.example/x', { fetchImpl, sleep: noSleep });
  assert.equal(r.verdict, 'dead');
  assert.equal(calls.length, 2);
});

test('a flaky host: two 503s then 200 passes after retries', async () => {
  const { fetchImpl } = scripted(503, 503, 503, 503, 200);
  assert.equal((await checkUrl('https://a.example/x', { fetchImpl, sleep: noSleep })).verdict, 'ok');
});

test('a host that keeps failing is unreachable (a warning), after 1 + 2 rounds', async () => {
  const { fetchImpl, calls } = scripted(503);
  const sleeps = [];
  const r = await checkUrl('https://a.example/x', { fetchImpl, sleep: async (ms) => sleeps.push(ms) });
  assert.equal(r.verdict, 'unreachable');
  assert.equal(calls.length, 6);
  assert.deepEqual(sleeps, [1000, 2000]);
});

test('timeout is unreachable; an unknown host is dead', async () => {
  const timeout = Object.assign(new Error('t'), { name: 'TimeoutError' });
  assert.equal((await checkUrl('https://a.example/', { fetchImpl: scripted(timeout).fetchImpl, sleep: noSleep })).why, 'timed out');
  const nx = Object.assign(new TypeError('fetch failed'), { cause: { code: 'ENOTFOUND' } });
  assert.equal((await checkUrl('https://nope.invalid/', { fetchImpl: scripted(nx).fetchImpl, sleep: noSleep })).verdict, 'dead');
});

test('host limiter: same host waits, other hosts do not', async () => {
  let t = 0;
  const sleeps = [];
  const limit = hostLimiter(1000, { now: () => t, sleep: async (ms) => { sleeps.push(ms); t += ms; } });
  await Promise.all([limit('a', async () => {}), limit('a', async () => {}), limit('b', async () => {})]);
  assert.deepEqual(sleeps, [1000]);
});

test('allowlist: host, subdomain, URL prefix, comments', () => {
  const allow = parseAllowlist('# c\nlinkedin.com  # bot wall\nhttps://x.example/private/\n\n');
  assert.deepEqual(allow, ['linkedin.com', 'https://x.example/private/']);
  assert.ok(isAllowed('https://www.linkedin.com/in/a', allow));
  assert.ok(isAllowed('https://linkedin.com/in/a', allow));
  assert.ok(!isAllowed('https://notlinkedin.com/', allow));
  assert.ok(isAllowed('https://x.example/private/a', allow));
  assert.ok(!isAllowed('https://x.example/public/a', allow));
});

test('cache: fresh hit skips the request, stale one does not, unreachable is not remembered, file round-trips', async () => {
  const urls = new Map([['https://a.example/1', 'p'], ['https://b.example/2', 'p'], ['https://c.example/3', 'q']]);
  const now = () => 1_000_000;
  const cache = { 'https://a.example/1': { at: 1_000_000 - 1000, verdict: 'ok' }, 'https://b.example/2': { at: 1_000_000 - CACHE_TTL_MS - 1, verdict: 'ok' } };
  const asked = [];
  const check = async (u) => { asked.push(u); return u.includes('c.example') ? { verdict: 'unreachable', why: 'HTTP 503' } : { verdict: 'ok' }; };
  const out = await checkAll(urls, { check, cache, now, limit: (h, f) => f() });
  assert.deepEqual(asked.sort(), ['https://b.example/2', 'https://c.example/3']);
  assert.equal(out.find((r) => r.url.includes('a.example')).fromCache, true);
  assert.ok(!('https://c.example/3' in cache));
  assert.equal(cached(cache, 'https://b.example/2', now()) === null, false); // refreshed by the run
  const dir = await mkdtemp(path.join(tmpdir(), 'links-'));
  const file = path.join(dir, 'sub', 'c.json');
  await saveCache(file, { ...cache, old: { at: now() - CACHE_TTL_MS - 1, verdict: 'ok' } }, now());
  const back = await loadCache(file);
  assert.ok(back['https://a.example/1'] && !back.old);
  assert.deepEqual(await loadCache(path.join(dir, 'missing.json')), {});
  assert.ok((await readFile(file, 'utf8')).endsWith('\n'));
});

test('addedUrls reads only added lines of a diff', () => {
  const diff = `--- a/src/x.md
+++ b/src/x.md
@@ -1 +1,2 @@
-see [old](https://old.example/gone)
+see [new](https://new.example/page#top). And <https://b.example/z>,
 context https://ctx.example/
`;
  assert.deepEqual([...addedUrls(diff)].sort(), ['https://b.example/z', 'https://new.example/page']);
});

test('only a dead link that is new fails; old dead, unreachable and allowlisted ones warn or vanish', () => {
  const r = (url, verdict) => ({ url, page: 'p', verdict, why: 'x' });
  const results = [r('https://new.example/dead', 'dead'), r('https://old.example/dead', 'dead'), r('https://new.example/slow', 'unreachable'), r('https://linkedin.com/a', 'dead'), r('https://ok.example/', 'ok')];
  const fresh = new Set(['https://new.example/dead', 'https://new.example/slow', 'https://linkedin.com/a']);
  const s = sortResults(results, { isNew: (u) => fresh.has(u), allow: ['linkedin.com'] });
  assert.deepEqual(s.errors.map((e) => e.url), ['https://new.example/dead']);
  assert.deepEqual(s.warnings.map((e) => e.url), ['https://old.example/dead', 'https://new.example/slow']);
  assert.equal(s.allowed.length, 1);
  assert.equal(sortResults(results, { allow: [] }).errors.length, 0); // no base: nothing is new
});

import { issueBody } from './external-links-issue.mjs';
test('weekly issue body marks links that were not in the previous run', () => {
  const report = { checked: 20, bad: [{ url: 'https://a.example/1', page: 'blog/x/index.html', verdict: 'dead', why: 'HTTP 404' }, { url: 'https://b.example/2', page: 'index.html', verdict: 'unreachable', why: 'timed out' }] };
  const body = issueBody(report, { bad: [{ url: 'https://b.example/2' }] });
  assert.match(body, /2 of 20/);
  assert.match(body, /\*\*new\*\* https:\/\/a\.example\/1 — HTTP 404 \(dead/);
  assert.doesNotMatch(body, /\*\*new\*\* https:\/\/b\.example/);
});
