export const feed = {
  version: 'https://jsonfeed.org/version/1.1',
  items: [
    { id: 'https://cxbyte.com/blog/private-mcp-hub/', url: 'https://cxbyte.com/blog/private-mcp-hub/', title: 'A private MCP hub on my Mac', summary: 'A small Go server gives Claude read-only access.', content_html: '<p>The hub runs behind <a href="https://cxbyte.com/">Cloudflare</a> Tunnel and Access.</p>', date_published: '2026-12-19T23:02:42.000Z', tags: ['mcp', 'go'] },
    { id: 'https://cxbyte.com/blog/agent-review-bottleneck/', url: 'https://cxbyte.com/blog/agent-review-bottleneck/', title: 'Review is the bottleneck', summary: 'Why reading agent output is the limit.', content_html: '<p>Producing work is no longer the limit. Reading it is. A hub of agents needs review.</p>', date_published: '2026-12-20T09:47:07.000Z', tags: ['ai-agents'] },
  ],
};
export const markdown = { 'private-mcp-hub': '# A private MCP hub on my Mac\n\nPublished: 2026-12-19\n\nBody.\n' };

// A fake site: /feed.json and /blog/<slug>.md. Records every path asked for.
export function fakeSite({ feedBody = JSON.stringify(feed), md = markdown } = {}) {
  const asked = [];
  const fetchText = async (path) => {
    asked.push(path);
    if (path === '/feed.json') return feedBody;
    const m = path.match(/^\/blog\/([a-z0-9-]+)\.md$/);
    if (m && md[m[1]]) return md[m[1]];
    throw new Error(`${path} answered 404`);
  };
  return { fetchText, asked };
}
