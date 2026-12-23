// Check for the site search (cxbyte/cxbyte.github.io#48), after a build.
// - dist/search-index.json exists, is small, and lists every published post (no drafts) with its title and
//   plain text (no front matter, no Markdown link targets);
// - /search/ has the search form and loads the index from the same site, with no cookies or browser storage;
// - the blog list has a search form that sends to /search/ (works without JavaScript).
// Usage: node scripts/check-search.mjs [dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const MAX_BYTES = 400 * 1024;

export function checkIndex(raw, published, drafts = []) {
  const errors = [];
  if (Buffer.byteLength(raw) > MAX_BYTES) errors.push(`search-index.json is ${Buffer.byteLength(raw)} bytes, over ${MAX_BYTES}`);
  let data;
  try { data = JSON.parse(raw); } catch { return ['search-index.json is not valid JSON']; }
  const posts = Array.isArray(data?.posts) ? data.posts : null;
  if (!posts) return ['search-index.json has no posts list'];
  const byUrl = new Map(posts.map((p) => [p.url, p]));
  for (const slug of published) {
    const p = byUrl.get(`/blog/${slug}/`);
    if (!p) { errors.push(`post ${slug} is not in the index`); continue; }
    if (!p.title) errors.push(`post ${slug} has no title in the index`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(p.date ?? '')) errors.push(`post ${slug} has no date in the index`);
    if (!p.text || p.text.length < 200) errors.push(`post ${slug} has almost no text in the index`);
    if (/^---/.test(p.text ?? '') || /\bpubDate:/.test(p.text ?? '')) errors.push(`post ${slug}: front matter leaked into the index`);
    if (/\]\((https?:|\/)/.test(p.text ?? '')) errors.push(`post ${slug}: Markdown link syntax left in the index text`);
  }
  for (const slug of drafts) if (byUrl.has(`/blog/${slug}/`)) errors.push(`draft ${slug} must not be in the index`);
  if (posts.length !== published.length) errors.push(`index has ${posts.length} posts, ${published.length} are published`);
  return errors;
}

export function checkPages(searchHtml, blogHtml) {
  const errors = [];
  if (!/<form[^>]*role="search"[^>]*action="\/search\/"/.test(searchHtml)) errors.push('/search/ has no search form');
  if (!searchHtml.includes('/search-index.json')) errors.push('/search/ does not load /search-index.json');
  if (/document\.cookie|localStorage|sessionStorage|indexedDB/.test(searchHtml)) errors.push('/search/ must not use cookies or browser storage');
  if (/<script[^>]+src="https?:/.test(searchHtml)) errors.push('/search/ must not load scripts from other sites');
  if (!/<form[^>]*role="search"[^>]*action="\/search\/"[^>]*method="get"/.test(blogHtml)) errors.push('/blog/ has no search form that sends to /search/');
  return errors;
}

async function main() {
  const dir = path.resolve('src/content/blog');
  const published = [];
  const drafts = [];
  for (const name of await readdir(dir)) {
    if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
    const src = await readFile(path.join(dir, name), 'utf8');
    const front = src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
    (/^draft:\s*true\s*$/m.test(front) ? drafts : published).push(name.replace(/\.(md|mdx)$/, ''));
  }
  const read = (p) => readFile(path.join(dist, p), 'utf8').catch(() => null);
  const [raw, searchHtml, blogHtml] = await Promise.all([read('search-index.json'), read('search/index.html'), read('blog/index.html')]);
  const errors = [];
  if (raw === null) errors.push('search-index.json was not built');
  else errors.push(...checkIndex(raw, published, drafts));
  if (searchHtml === null || blogHtml === null) errors.push('search/index.html or blog/index.html was not built');
  else errors.push(...checkPages(searchHtml, blogHtml));
  if (published.length === 0) errors.push('no published posts found: the check cannot prove anything');
  if (errors.length) {
    console.error('search check failed:\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log(`search ok: ${published.length} posts in the index (${Buffer.byteLength(raw)} bytes)`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
