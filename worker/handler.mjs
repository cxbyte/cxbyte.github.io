// Remote, read-only MCP endpoint for the public cxbyte.com blog (#66). worker.mjs runs it as a Cloudflare Worker.
// MCP Streamable HTTP, stateless, JSON replies: POST /mcp. Two tools, search_posts and get_post, built on the
// same logic as the stdio server (../mcp/blog.mjs). Data only from the public site: /feed.json and /blog/<slug>.md.
// No secrets, no bindings, no storage; request bodies are never logged. Design: cxbyte/avatar
// decisions/designs/cxbyte.github.io-64-blog-mcp-endpoint.md.
import { DEFAULT_ORIGIN, getPost, loadFeed, searchPosts, siteFetcher } from '../mcp/blog.mjs';

export const MAX_BODY = 16 * 1024;
export const MAX_REPLY = 1024 * 1024;
export const CACHE_SECONDS = 300;
const PROTOCOL = '2025-03-26';
const SUPPORTED = new Set(['2024-11-05', '2025-03-26', '2025-06-18']);
const INFO = { name: 'cxbyte-blog', version: '0.1.0' };
const DOCS = 'https://github.com/cxbyte/cxbyte.github.io/tree/master/worker';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'POST, OPTIONS',
  'access-control-allow-headers': 'content-type, accept, mcp-protocol-version, mcp-session-id',
  'access-control-max-age': '86400',
};

export const TOOLS = [
  {
    name: 'search_posts',
    description: 'Search the blog by words. Returns the best matches with slug, title, date, tags, summary and a short snippet.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 2, maxLength: 200 },
        limit: { type: 'integer', minimum: 1, maximum: 20 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
  {
    name: 'get_post',
    description: 'Get one blog post as Markdown by its slug (the last part of its URL, e.g. "private-mcp-hub").',
    inputSchema: {
      type: 'object',
      properties: { slug: { type: 'string', minLength: 1, maxLength: 100 } },
      required: ['slug'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
  },
];

const send = (status, body, extra = {}) =>
  new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { ...CORS, ...(body === null ? {} : { 'content-type': 'application/json' }), ...extra },
  });
const rpcError = (id, code, message) => send(200, { jsonrpc: '2.0', id: id ?? null, error: { code, message } });
const result = (id, value) => send(200, { jsonrpc: '2.0', id, result: value });
const toolText = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
const toolFail = (message) => ({ isError: true, content: [{ type: 'text', text: `Error: ${message}` }] });

// Feed cache: the Cache API on a Worker, a plain Map elsewhere (tests). Five minutes either way.
function cachedFetcher(fetchText, now, store) {
  return async (path) => {
    const hit = store.get(path);
    if (hit && now() - hit.at < CACHE_SECONDS * 1000) return hit.text;
    const text = await fetchText(path);
    store.set(path, { at: now(), text });
    return text;
  };
}

async function callTool(name, args, fetchText) {
  if (!TOOLS.some((t) => t.name === name)) return null; // a tool that is not listed can't be called
  const a = args && typeof args === 'object' && !Array.isArray(args) ? args : {};
  try {
    if (name === 'search_posts') {
      if (typeof a.query !== 'string' || a.query.length < 2 || a.query.length > 200) return toolFail('query must be 2 to 200 characters');
      if (a.limit !== undefined && !(Number.isInteger(a.limit) && a.limit >= 1 && a.limit <= 20)) return toolFail('limit must be an integer from 1 to 20');
      return toolText(searchPosts(await loadFeed(fetchText), a.query, a.limit ?? 5));
    }
    if (name === 'get_post') {
      if (typeof a.slug !== 'string' || a.slug.length < 1 || a.slug.length > 100) return toolFail('slug must be 1 to 100 characters');
      return toolText(await getPost(fetchText, await loadFeed(fetchText), a.slug));
    }
  } catch (e) {
    return toolFail(e.message);
  }
  return null;
}

export function createHandler({ fetchImpl = globalThis.fetch, origin = DEFAULT_ORIGIN, now = Date.now } = {}) {
  const store = new Map();
  const fetchText = cachedFetcher(siteFetcher(origin, fetchImpl), now, store);

  return async function handle(request) {
    const url = new URL(request.url);
    if (url.pathname !== '/mcp') return send(404, { error: 'not found' });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
    if (request.method !== 'POST') {
      return send(405, { error: `POST JSON-RPC to /mcp; see ${DOCS}` }, { allow: 'POST' });
    }

    const declared = Number(request.headers.get('content-length') ?? 0);
    if (declared > MAX_BODY) return send(413, { error: 'request too large' });
    const raw = await request.text();
    if (raw.length > MAX_BODY) return send(413, { error: 'request too large' });

    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return rpcError(null, -32700, 'parse error');
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
      return rpcError(msg && msg.id, -32600, 'invalid request');
    }
    const { id, method, params } = msg;
    const isNotification = id === undefined || id === null;
    if (isNotification) {
      return method.startsWith('notifications/') ? new Response(null, { status: 202, headers: CORS }) : rpcError(null, -32600, 'invalid request');
    }

    switch (method) {
      case 'initialize': {
        const asked = params && params.protocolVersion;
        return result(id, {
          protocolVersion: SUPPORTED.has(asked) ? asked : PROTOCOL,
          capabilities: { tools: { listChanged: false } },
          serverInfo: INFO,
        });
      }
      case 'ping':
        return result(id, {});
      case 'tools/list':
        return result(id, { tools: TOOLS });
      case 'tools/call': {
        const out = await callTool(params && params.name, params && params.arguments, fetchText);
        if (out === null) return rpcError(id, -32602, 'unknown tool');
        const body = JSON.stringify({ jsonrpc: '2.0', id, result: out });
        if (body.length > MAX_REPLY) return result(id, toolFail('reply too large'));
        return new Response(body, { status: 200, headers: { ...CORS, 'content-type': 'application/json' } });
      }
      default:
        return rpcError(id, -32601, 'method not found');
    }
  };
}
