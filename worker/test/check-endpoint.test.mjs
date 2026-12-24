import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { checkEndpoint, fakeSite, main } from '../check-endpoint.mjs';
import { createHandler, TOOLS } from '../handler.mjs';

// Serves a fetch-style handler over HTTP on a free localhost port, in Node.
async function serve(handler) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const answer = await handler(new Request(`http://localhost${req.url}`, { method: req.method, headers: req.headers, body: Buffer.concat(chunks) }));
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(await answer.text());
  });
  await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
  return {
    url: `http://127.0.0.1:${server.address().port}/mcp`,
    close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }),
  };
}

// Runs the check against a Worker whose answer to one method (or tool) is replaced.
async function check(change = {}) {
  const real = createHandler({ fetchImpl: fakeSite });
  const s = await serve(async (request) => {
    const msg = await request.clone().json();
    const other = change[msg.params?.name ?? msg.method];
    if (!other) return real(request);
    return other instanceof Response ? other : Response.json({ jsonrpc: '2.0', id: msg.id, ...other });
  });
  try {
    return await checkEndpoint(s.url, { timeout: 2000 });
  } finally {
    await s.close();
  }
}
const list = (tools) => ({ 'tools/list': { result: { tools } } });
const text = (value) => ({ result: { content: [{ type: 'text', text: JSON.stringify(value) }] } });

test('a healthy endpoint passes over HTTP', async () => {
  assert.match(await check(), /exactly 2 read-only tools, and both answer/);
});

test('a third tool, a second page, a missing tool or a tool that may write fails', async () => {
  await assert.rejects(check(list([...TOOLS, { name: 'delete_post' }])), /expected exactly get_post, search_posts; got delete_post, get_post, search_posts/);
  await assert.rejects(check({ 'tools/list': { result: { tools: TOOLS, nextCursor: 'p2' } } }), /second page/);
  await assert.rejects(check(list(TOOLS.slice(1))), /expected exactly/);
  await assert.rejects(check(list([])), /got none/);
  await assert.rejects(check(list(TOOLS.map((t) => ({ ...t, annotations: {} })))), /not marked read-only/);
});

test('an endpoint that does not answer, or answers with an error, fails', async () => {
  const gone = await serve(() => new Response());
  await gone.close();
  await assert.rejects(checkEndpoint(gone.url, { timeout: 2000 }), (e) => /no answer/.test(e.message) && e.noHost === false);
  await assert.rejects(check({ 'tools/list': new Response('down', { status: 503 }) }), /HTTP 503/);
  await assert.rejects(check({ 'tools/list': new Response('<html>') }), /not JSON/);
  await assert.rejects(check({ 'tools/list': { error: { code: -32601, message: 'x' } } }), /JSON-RPC error -32601/);
});

test('a tool that fails or finds nothing fails', async () => {
  await assert.rejects(check({ search_posts: { result: { isError: true, content: [] } } }), /search_posts: the tool answered with an error/);
  await assert.rejects(check({ search_posts: text([]) }), /no post found/);
  await assert.rejects(check({ get_post: { result: { isError: true, content: [] } } }), /get_post: the tool answered with an error/);
  await assert.rejects(check({ get_post: text({ slug: 'private-mcp-hub', markdown: '' }) }), /no Markdown/);
});

test('the command refuses unknown options', async () => {
  assert.equal(await main(['--nope'], { log: () => {} }), 2);
});

test('a missing host is a failure after three tries, a notice with --allow-no-host; other failures always fail', async (t) => {
  let code = 'ENOTFOUND';
  const fetches = t.mock.method(globalThis, 'fetch', async () => {
    throw new TypeError('fetch failed', { cause: { code } });
  });
  const lines = [];
  const go = (...flags) => main(['https://blog-mcp.example/mcp', ...flags], { pause: 0, log: (l) => lines.push(l) });
  assert.equal(await go(), 1);
  assert.equal(fetches.mock.callCount(), 3);
  assert.match(lines.at(-1), /^::error .*no answer \(ENOTFOUND\)/);
  assert.equal(await go('--allow-no-host'), 0);
  assert.match(lines.at(-1), /^::notice /);
  code = 'ECONNREFUSED';
  assert.equal(await go('--allow-no-host'), 1);
});

test('the workflow only reads: no secrets, no write permission, one public URL', () => {
  const wf = readFileSync(new URL('../../.github/workflows/blog-mcp-check.yml', import.meta.url), 'utf8');
  assert.doesNotMatch(wf, /secrets\./);
  assert.doesNotMatch(wf, /:\s*write\b/);
  assert.deepEqual(wf.match(/check-endpoint\.mjs \S+/g), ['check-endpoint.mjs https://blog-mcp.cxbyte.com/mcp']);
});
