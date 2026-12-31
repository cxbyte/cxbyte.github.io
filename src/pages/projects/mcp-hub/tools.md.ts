// /projects/mcp-hub/tools.md: the tool list as plain Markdown, next to its HTML page.
import type { APIRoute } from 'astro';
import { SITE } from '../../../data/site';
import doc from '../../../data/mcp-hub-tools.json';
import { TOOLS_PATH, toolsMarkdown } from '../../../lib/hub-tools.mjs';

export const GET: APIRoute = () =>
  new Response(toolsMarkdown(doc, new URL(TOOLS_PATH, SITE.url).href), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
