// Check the feeds in dist (cxbyte/cxbyte.github.io#53): /rss.xml and /feed.json must carry the full text of
// every published post, and /feed.json must be a valid JSON Feed 1.1. Relative links inside the text would
// break outside the site, so they fail the check. rss.xml and the sitemaps must be well-formed XML, and the sitemap
// must list every published post and no other (#27, scripts/feed-xml.mjs).
// Usage: node scripts/check-feeds.mjs [dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { rssItems, sitemapErrors, xmlErrors } from './feed-xml.mjs';

const dist = path.resolve(process.argv[2] ?? 'dist');
const origin = 'https://cxbyte.com';
const errors = [];

const slugs = [];
const dir = path.resolve('src/content/blog');
for (const name of await readdir(dir)) {
  if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
  const src = await readFile(path.join(dir, name), 'utf8');
  if (/^draft:\s*true\s*$/m.test(src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '')) continue;
  slugs.push(name.replace(/\.(md|mdx)$/, ''));
}
if (slugs.length === 0) errors.push('no published posts found: the check cannot prove anything');

const relative = (html) => /\b(?:href|src)=(?:"|&quot;)\/(?!\/)/.test(html);
const MIN_TEXT = 500; // a full post is far longer than its one-line description

// RSS
let rss = '';
try {
  rss = await readFile(path.join(dist, 'rss.xml'), 'utf8');
} catch {
  errors.push('rss.xml was not built');
}
const rssBad = rss ? xmlErrors('rss.xml', rss) : [];
errors.push(...rssBad);
const items = rss && !rssBad.length ? rssItems(rss) : new Map();
if (items.size && items.size !== slugs.length) errors.push(`rss.xml lists ${items.size} items, ${slugs.length} posts are published`);
for (const slug of slugs) {
  const enc = items.get(`${origin}/blog/${slug}/`);
  if (enc === undefined) {
    errors.push(`rss.xml does not list ${slug}`);
    continue;
  }
  if (enc.length < MIN_TEXT) errors.push(`rss.xml: ${slug} has no full text (<content:encoded> missing or short)`);
  if (relative(enc)) errors.push(`rss.xml: ${slug} has relative links in its text`);
}

// JSON Feed
let feed;
try {
  feed = JSON.parse(await readFile(path.join(dist, 'feed.json'), 'utf8'));
} catch (e) {
  errors.push(`feed.json is missing or not valid JSON (${e.message})`);
}
if (feed) {
  if (feed.version !== 'https://jsonfeed.org/version/1.1') errors.push('feed.json: version must be https://jsonfeed.org/version/1.1');
  for (const k of ['title', 'home_page_url', 'feed_url']) if (!feed[k]) errors.push(`feed.json lacks ${k}`);
  if (feed.feed_url !== `${origin}/feed.json`) errors.push(`feed.json: feed_url is ${feed.feed_url}`);
  if (!Array.isArray(feed.items)) errors.push('feed.json: items must be an array');
  for (const slug of slugs) {
    const it = (feed.items ?? []).find((i) => i.url === `${origin}/blog/${slug}/`);
    if (!it) {
      errors.push(`feed.json does not list ${slug}`);
      continue;
    }
    if (it.id !== it.url) errors.push(`feed.json: ${slug} id must equal its url`);
    if (!it.title || Number.isNaN(Date.parse(it.date_published))) errors.push(`feed.json: ${slug} needs a title and a valid date_published`);
    if ((it.content_html ?? '').length < MIN_TEXT) errors.push(`feed.json: ${slug} has no full text (content_html missing or short)`);
    if (relative(it.content_html ?? '')) errors.push(`feed.json: ${slug} has relative links in its text`);
  }
  if ((feed.items ?? []).length !== slugs.length) errors.push(`feed.json lists ${(feed.items ?? []).length} items, ${slugs.length} posts are published`);
}

// Sitemap
errors.push(...(await sitemapErrors(dist, slugs)));

if (errors.length) {
  console.error('feeds check failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(`feeds ok: ${slugs.length} posts with full text in rss.xml and feed.json, all in the sitemap`);
