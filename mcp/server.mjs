#!/usr/bin/env node
// Read-only MCP server for the public cxbyte.com blog (#54). Two tools: search_posts and get_post.
// Transport: stdio. Data: https://cxbyte.com/feed.json and /blog/<slug>.md (override with BLOG_ORIGIN).
// It holds no credentials and reads nothing else.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { DEFAULT_ORIGIN, getPost, loadFeed, searchPosts, siteFetcher } from './blog.mjs';

export function createServer(fetchText) {
  const server = new McpServer({ name: 'cxbyte-blog', version: '0.1.0' });
  const readOnly = { readOnlyHint: true, openWorldHint: true };
  const text = (value) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] });
  const fail = (e) => ({ isError: true, content: [{ type: 'text', text: `Error: ${e.message}` }] });

  server.registerTool(
    'search_posts',
    {
      description: 'Search the blog by words. Returns the best matches with slug, title, date, tags, summary and a short snippet.',
      inputSchema: { query: z.string().min(2).max(200), limit: z.number().int().min(1).max(20).optional() },
      annotations: readOnly,
    },
    async ({ query, limit }) => {
      try {
        return text(searchPosts(await loadFeed(fetchText), query, limit ?? 5));
      } catch (e) {
        return fail(e);
      }
    },
  );

  server.registerTool(
    'get_post',
    {
      description: 'Get one blog post as Markdown by its slug (the last part of its URL, e.g. "private-mcp-hub").',
      inputSchema: { slug: z.string().min(1).max(100) },
      annotations: readOnly,
    },
    async ({ slug }) => {
      try {
        return text(await getPost(fetchText, await loadFeed(fetchText), slug));
      } catch (e) {
        return fail(e);
      }
    },
  );
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const server = createServer(siteFetcher(process.env.BLOG_ORIGIN || DEFAULT_ORIGIN));
  await server.connect(new StdioServerTransport());
}
