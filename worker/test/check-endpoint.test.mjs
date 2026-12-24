import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { checkEndpoint, fakeSite, main, serve } from '../check-endpoint.mjs';
import { createHandler, TOOLS } from '../worker.mjs';

const script = fileURLToPath(new URL('../check-endpoint.mjs', import.meta.url));
const run = (...args) =>
  new Promise((ok) => execFile(process.execPath, [script, ...args], (e, stdout) => ok({ code: e?.code ?? 0, stdout })));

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

test('a third tool, a missing tool or a tool that may write fails', async () => {
  await assert.rejects(check(list([...TOOLS, { name: 'delete_post' }])), /expected exactly get_post, search_posts; got delete_post, get_post, search_posts/);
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

test('the command checks the Worker of this checkout and refuses unknown options', async () => {
  const local = await run();
  assert.equal(local.code, 0, local.stdout);
  assert.match(local.stdout, /local Worker: exactly 2/);
  assert.equal((await run('--nope')).code, 2);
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
