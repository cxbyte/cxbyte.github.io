import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import * as entry from '../worker.mjs';
import { createHandler, MAX_BODY, TOOLS } from '../handler.mjs';
import { feed, markdown } from '../../mcp/test/fixtures.mjs';

// A fake site behind fetch: /feed.json and /blog/<slug>.md. Records every URL asked for.
function site({ feedBody = JSON.stringify(feed) } = {}) {
  const asked = [];
  const fetchImpl = async (url) => {
    const u = new URL(url);
    asked.push(u.href);
    if (u.pathname === '/feed.json') return new Response(feedBody);
    const m = u.pathname.match(/^\/blog\/([a-z0-9-]+)\.md$/);
    if (m && markdown[m[1]]) return new Response(markdown[m[1]]);
    return new Response('nope', { status: 404 });
  };
  return { fetchImpl, asked };
}
const post = (body, init = {}) =>
  new Request('https://blog-mcp.example/mcp', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), ...init });
const rpc = (method, params, id = 1) => ({ jsonrpc: '2.0', id, method, params });
const call = async (h, req) => {
  const res = await h(req);
  return { res, json: res.headers.get('content-type')?.includes('json') ? await res.json() : null };
};

test('initialize answers with tools capability and server info', async () => {
  const h = createHandler(site());
  const { res, json } = await call(h, post(rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } })));
  assert.equal(res.status, 200);
  assert.equal(json.result.protocolVersion, '2025-06-18');
  assert.ok(json.result.capabilities.tools);
  assert.equal(json.result.serverInfo.name, 'cxbyte-blog');
  const unknown = await call(h, post(rpc('initialize', { protocolVersion: '1999-01-01' })));
  assert.equal(unknown.json.result.protocolVersion, '2025-03-26');
});

test('tools/list: exactly two tools, both read-only', async () => {
  const { json } = await call(createHandler(site()), post(rpc('tools/list')));
  assert.deepEqual(json.result.tools.map((t) => t.name).sort(), ['get_post', 'search_posts']);
  for (const t of json.result.tools) assert.equal(t.annotations.readOnlyHint, true);
  assert.equal(TOOLS.length, 2);
});

test('search_posts and get_post return the same data as the stdio server', async () => {
  const h = createHandler(site());
  const s = await call(h, post(rpc('tools/call', { name: 'search_posts', arguments: { query: 'private hub' } })));
  assert.equal(JSON.parse(s.json.result.content[0].text)[0].slug, 'private-mcp-hub');
  const g = await call(h, post(rpc('tools/call', { name: 'get_post', arguments: { slug: 'private-mcp-hub' } })));
  assert.match(JSON.parse(g.json.result.content[0].text).markdown, /^# A private MCP hub/);
});

test('tool errors come back as isError results, not crashes', async () => {
  const h = createHandler(site());
  for (const [name, args] of [
    ['get_post', { slug: '../x' }],
    ['get_post', { slug: 'nothing-here' }],
    ['get_post', {}],
    ['search_posts', { query: 'x' }],
    ['search_posts', { query: 'hub', limit: 99 }],
    ['search_posts', null],
  ]) {
    const { json } = await call(h, post(rpc('tools/call', { name, arguments: args })));
    assert.equal(json.result.isError, true, `${name} ${JSON.stringify(args)}`);
  }
  const down = createHandler(site({ feedBody: 'not json' }));
  const r = await call(down, post(rpc('tools/call', { name: 'search_posts', arguments: { query: 'hub' } })));
  assert.equal(r.json.result.isError, true);
});

test('unknown tool and unknown method are refused', async () => {
  const h = createHandler(site());
  assert.equal((await call(h, post(rpc('tools/call', { name: 'delete_post', arguments: {} })))).json.error.code, -32602);
  for (const m of ['resources/list', 'prompts/list', 'tools/delete', 'logging/setLevel']) {
    assert.equal((await call(h, post(rpc(m)))).json.error.code, -32601, m);
  }
});

test('notifications get 202, ping works, bad JSON and bad shape are errors', async () => {
  const h = createHandler(site());
  const n = await h(post({ jsonrpc: '2.0', method: 'notifications/initialized' }));
  assert.equal(n.status, 202);
  assert.deepEqual((await call(h, post(rpc('ping')))).json.result, {});
  assert.equal((await call(h, post('{not json'))).json.error.code, -32700);
  assert.equal((await call(h, post('[1,2]'))).json.error.code, -32600);
  assert.equal((await call(h, post({ jsonrpc: '1.0', id: 1, method: 'ping' }))).json.error.code, -32600);
});

test('GET is 405 with Allow, other paths 404, OPTIONS is a CORS preflight', async () => {
  const h = createHandler(site());
  const g = await h(new Request('https://blog-mcp.example/mcp'));
  assert.equal(g.status, 405);
  assert.equal(g.headers.get('allow'), 'POST');
  assert.equal((await h(new Request('https://blog-mcp.example/'))).status, 404);
  assert.equal((await h(new Request('https://blog-mcp.example/feed.json', { method: 'POST', body: '{}' }))).status, 404);
  const o = await h(new Request('https://blog-mcp.example/mcp', { method: 'OPTIONS' }));
  assert.equal(o.status, 204);
  assert.equal(o.headers.get('access-control-allow-origin'), '*');
  assert.match(o.headers.get('access-control-allow-methods'), /POST/);
});

test('every answer carries the CORS header', async () => {
  const h = createHandler(site());
  for (const req of [post(rpc('ping')), post('{bad'), new Request('https://blog-mcp.example/mcp'), new Request('https://blog-mcp.example/x')]) {
    assert.equal((await h(req)).headers.get('access-control-allow-origin'), '*');
  }
});

test('an oversized body is refused before it is parsed', async () => {
  const h = createHandler(site());
  const big = JSON.stringify(rpc('tools/call', { name: 'search_posts', arguments: { query: 'a'.repeat(MAX_BODY) } }));
  assert.equal((await h(post(big))).status, 413);
});

test('the Worker only asks the fixed origin for /feed.json and validated /blog/<slug>.md', async () => {
  const s = site();
  const h = createHandler(s);
  await h(post(rpc('tools/call', { name: 'get_post', arguments: { slug: 'https://evil.example/x' } })));
  await h(post(rpc('tools/call', { name: 'get_post', arguments: { slug: '../../etc/passwd' } })));
  await h(post(rpc('tools/call', { name: 'get_post', arguments: { slug: 'private-mcp-hub' } })));
  for (const u of s.asked) assert.match(u, /^https:\/\/cxbyte\.com\/(feed\.json|blog\/[a-z0-9-]+\.md)$/);
});

test('the feed is cached for five minutes, then fetched again', async () => {
  const s = site();
  let t = 0;
  const h = createHandler({ ...s, now: () => t });
  const q = () => h(post(rpc('tools/call', { name: 'search_posts', arguments: { query: 'hub' } })));
  await q();
  await q();
  assert.equal(s.asked.filter((u) => u.endsWith('/feed.json')).length, 1);
  t = 301_000;
  await q();
  assert.equal(s.asked.filter((u) => u.endsWith('/feed.json')).length, 2);
});

test('a redirect from the site is not followed', async () => {
  let opts;
  const moved = () => new Response(JSON.stringify(feed), { status: 302, headers: { location: 'https://evil.example/' } });
  const h = createHandler({ fetchImpl: async (u, o) => { opts = o; return moved(); } });
  const { json } = await call(h, post(rpc('tools/call', { name: 'search_posts', arguments: { query: 'hub' } })));
  assert.equal(opts.redirect, 'manual');
  assert.equal(json.result.isError, true);
});

test('the Worker reads no env binding, no secret, and logs nothing', () => {
  for (const file of ['../worker.mjs', '../handler.mjs']) {
    const src = readFileSync(new URL(file, import.meta.url), 'utf8');
    assert.doesNotMatch(src, /\benv\b/);
    assert.doesNotMatch(src, /console\./);
  }
  // Cloudflare's runtime does not start an entry module with other exports.
  assert.deepEqual(Object.keys(entry), ['default']);
  assert.equal(typeof entry.default.fetch, 'function');
  const toml = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  assert.doesNotMatch(toml, /^\s*(\[vars\]|\[\[(kv|d1|r2)|account_id)/m);
  // The only route is the custom domain of the endpoint (#67).
  assert.match(toml, /^routes = \[\{ pattern = "blog-mcp\.cxbyte\.com", custom_domain = true \}\]$/m);
  assert.equal((toml.match(/pattern\s*=/g) ?? []).length, 1);
});

test('the deploy workflow is manual only and reads exactly the two Cloudflare secrets', () => {
  const wf = readFileSync(new URL('../../.github/workflows/deploy-worker.yml', import.meta.url), 'utf8');
  const on = wf.match(/^on:\n([\s\S]*?)^permissions:/m)[1];
  assert.match(on, /^  workflow_dispatch:/m);
  assert.doesNotMatch(on, /^  (push|pull_request|schedule|workflow_run|release)\b/m);
  const secrets = [...new Set([...wf.matchAll(/secrets\.([A-Z_]+)/g)].map((m) => m[1]))].sort();
  assert.deepEqual(secrets, ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']);
  assert.match(wf, /inputs\.confirm == 'deploy'/);
  assert.match(wf, /wrangler@\d+\.\d+\.\d+ deploy/); // pinned version
});
