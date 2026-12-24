#!/usr/bin/env node
// Check of the blog MCP endpoint (#69): tools/list must name exactly search_posts and get_post, and both must answer.
// It only reads: three POSTs, no credentials; replies are never printed, only what is wrong with them.
//
//   node worker/check-endpoint.mjs                    worker.mjs of this checkout in workerd, the runtime Cloudflare
//                                                     runs, on localhost, with a fake site behind it; used on pull
//                                                     requests. Needs `npm ci --prefix worker` (miniflare)
//   node worker/check-endpoint.mjs https://host/mcp   the public endpoint, with the real site behind it
//     --allow-no-host   a host name that does not exist is a notice, not a failure: nothing is deployed yet (#67)
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { feed, markdown } from '../mcp/test/fixtures.mjs';

const EXPECTED = ['get_post', 'search_posts'];
const QUERY = 'mcp'; // the fixtures and the real blog both have posts about it
const NO_HOST = new Set(['ENOTFOUND']);

async function rpc(url, method, params, timeout) {
  const what = params?.name ? `${method} ${params.name}` : method;
  let res;
  let text;
  try {
    res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      signal: AbortSignal.timeout(timeout),
    });
    text = await res.text();
  } catch (e) {
    const code = e.cause?.code;
    throw Object.assign(new Error(`${what}: no answer (${code ?? e.name})`), { noHost: NO_HOST.has(code) });
  }
  if (res.status !== 200) throw new Error(`${what}: HTTP ${res.status}`);
  let msg;
  try {
    msg = JSON.parse(text);
  } catch {
    throw new Error(`${what}: the answer is not JSON`);
  }
  if (!msg?.result) throw new Error(`${what}: no result (JSON-RPC error ${Number(msg?.error?.code) || 'unknown'})`);
  return msg.result;
}

async function callTool(url, name, args, timeout) {
  const result = await rpc(url, 'tools/call', { name, arguments: args }, timeout);
  if (result.isError) throw new Error(`tools/call ${name}: the tool answered with an error`);
  try {
    return JSON.parse(result.content[0].text);
  } catch {
    throw new Error(`tools/call ${name}: the reply has no JSON text`);
  }
}

// Resolves to a one-line summary, or throws with the first thing that is wrong.
export async function checkEndpoint(url, { timeout = 15_000 } = {}) {
  const { tools, nextCursor } = await rpc(url, 'tools/list', undefined, timeout);
  const names = (Array.isArray(tools) ? tools : []).map((t) => String(t?.name).slice(0, 60)).sort();
  if (JSON.stringify(names) !== JSON.stringify(EXPECTED)) {
    throw new Error(`tools/list: expected exactly ${EXPECTED.join(', ')}; got ${names.join(', ') || 'none'}`);
  }
  if (nextCursor) throw new Error('tools/list: there are more tools on a second page');
  const writable = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name);
  if (writable.length) throw new Error(`tools/list: not marked read-only: ${writable.join(', ')}`);

  const found = await callTool(url, 'search_posts', { query: QUERY }, timeout);
  const slug = Array.isArray(found) ? found[0]?.slug : undefined;
  if (typeof slug !== 'string') throw new Error(`tools/call search_posts: no post found for "${QUERY}"`);

  const post = await callTool(url, 'get_post', { slug }, timeout);
  if (post?.slug !== slug || typeof post.markdown !== 'string' || !post.markdown.trim()) {
    throw new Error('tools/call get_post: no Markdown for the post that search_posts found');
  }
  return `exactly ${EXPECTED.length} read-only tools, and both answer`;
}

// The site the local Worker reads: the fixtures of the mcp tests, and 404 for the rest.
export async function fakeSite(url) {
  const { pathname } = new URL(url);
  if (pathname === '/feed.json') return new Response(JSON.stringify(feed));
  const md = markdown[pathname.match(/^\/blog\/([a-z0-9-]+)\.md$/)?.[1]];
  return md ? new Response(md) : new Response('not found', { status: 404 });
}

// Starts the entry module as wrangler.toml describes it. Every request the Worker makes goes to the fake site.
async function localWorker() {
  const { convertV4MiniflareOptions, Miniflare, Response: Reply } = await import('miniflare');
  const file = (name) => fileURLToPath(new URL(name, import.meta.url));
  const toml = readFileSync(file('wrangler.toml'), 'utf8');
  const setting = (key) => toml.match(new RegExp(`^${key} = "([^"]+)"$`, 'm'))[1];
  const mf = new Miniflare(convertV4MiniflareOptions({
    host: '127.0.0.1',
    port: 0,
    modulesRoot: file('..'),
    modules: [setting('main'), 'handler.mjs', '../mcp/blog.mjs'].map((name) => ({ type: 'ESModule', path: file(name) })),
    compatibilityDate: setting('compatibility_date'),
    outboundService: async (request) => {
      const answer = await fakeSite(request.url);
      return new Reply(await answer.text(), { status: answer.status });
    },
  }));
  return { url: new URL('/mcp', await mf.ready).href, close: () => mf.dispose() };
}

// Exit code. The public endpoint gets three tries, so one lost connection is not an alarm.
export async function main(argv, { pause = 10_000, log = console.log } = {}) {
  const allowNoHost = argv.includes('--allow-no-host');
  const [target, ...rest] = argv.filter((a) => a !== '--allow-no-host');
  if (rest.length || target?.startsWith('-')) {
    log('usage: check-endpoint.mjs [https://host/mcp] [--allow-no-host]');
    return 2;
  }
  const local = target ? undefined : await localWorker();
  const where = target ?? 'local Worker';
  try {
    for (let left = target ? 2 : 0; ; left--) {
      try {
        log(`${where}: ${await checkEndpoint(target ?? local.url)}`);
        return 0;
      } catch (e) {
        if (e.noHost && allowNoHost) {
          log(`::notice title=Blog MCP endpoint::${where} has no address yet: not deployed (#67), nothing to check`);
          return 0;
        }
        if (left === 0) {
          log(`::error title=Blog MCP endpoint::${where}: ${e.message}`);
          return 1;
        }
        log(`${e.message}; trying again`);
        await new Promise((ok) => setTimeout(ok, pause));
      }
    }
  } finally {
    await local?.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = await main(process.argv.slice(2));
