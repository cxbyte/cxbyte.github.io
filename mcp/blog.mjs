// Pure logic of the blog MCP server (#54): load the public feed, search it, fetch one post.
// Reads public site content only: /feed.json and /blog/<slug>.md on the configured origin. No secrets, no
// local files, no other hosts. The network calls go through an injectable `fetchText` so tests need none.

export const DEFAULT_ORIGIN = 'https://cxbyte.com';
const MAX_BYTES = 2 * 1024 * 1024;
const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,99}$/;

// Fetch text from the site; refuses any URL outside the origin, large bodies and slow answers.
export function siteFetcher(origin = DEFAULT_ORIGIN, fetchImpl = globalThis.fetch) {
  return async function fetchText(path) {
    const url = new URL(path, origin);
    if (url.origin !== new URL(origin).origin) throw new Error('refusing to fetch outside the site');
    // 'manual' hands back the redirect itself, which is not ok; Cloudflare's runtime does not know 'error'.
    const res = await fetchImpl(url, { signal: AbortSignal.timeout(10_000), redirect: 'manual' });
    if (!res.ok) throw new Error(`${url.pathname} answered ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_BYTES) throw new Error(`${url.pathname} is too large`);
    return text;
  };
}

export const slugOf = (item) => String(item.url ?? '').replace(/\/+$/, '').split('/').pop();

export async function loadFeed(fetchText) {
  const feed = JSON.parse(await fetchText('/feed.json'));
  if (!Array.isArray(feed.items)) throw new Error('feed.json has no items');
  return feed.items;
}

const plain = (html) =>
  String(html ?? '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();

const terms = (q) => String(q).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((t) => t.length > 1);

// Score: a term in the title counts 5, in a tag 3, in the summary 2, in the text 1 (once per place).
export function searchPosts(items, query, limit = 5) {
  const ts = terms(query);
  if (ts.length === 0) return [];
  const out = [];
  for (const it of items) {
    const title = String(it.title ?? '').toLowerCase();
    const tags = (it.tags ?? []).join(' ').toLowerCase();
    const summary = String(it.summary ?? '').toLowerCase();
    const body = plain(it.content_html);
    const low = body.toLowerCase();
    let score = 0;
    for (const t of ts) {
      if (title.includes(t)) score += 5;
      if (tags.includes(t)) score += 3;
      if (summary.includes(t)) score += 2;
      if (low.includes(t)) score += 1;
    }
    if (score === 0) continue;
    const at = Math.max(0, ts.map((t) => low.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0] ?? 0);
    out.push({
      score,
      slug: slugOf(it),
      title: it.title,
      url: it.url,
      date: String(it.date_published ?? '').slice(0, 10),
      tags: it.tags ?? [],
      summary: it.summary ?? '',
      snippet: (at > 0 ? '…' : '') + body.slice(Math.max(0, at - 60), at + 200) + (body.length > at + 200 ? '…' : ''),
    });
  }
  return out.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date)).slice(0, Math.min(Math.max(limit, 1), 20));
}

// One post as Markdown (the site's own /blog/<slug>.md); falls back to the feed's text if that is missing.
export async function getPost(fetchText, items, slug) {
  if (!SLUG_RE.test(String(slug))) throw new Error('slug must be lowercase letters, digits and hyphens');
  const it = items.find((i) => slugOf(i) === slug);
  if (!it) throw new Error(`no post with slug "${slug}"`);
  let markdown;
  try {
    markdown = await fetchText(`/blog/${slug}.md`);
  } catch {
    markdown = `# ${it.title}\n\n${plain(it.content_html)}\n`;
  }
  return { slug, title: it.title, url: it.url, date: String(it.date_published ?? '').slice(0, 10), tags: it.tags ?? [], markdown };
}
