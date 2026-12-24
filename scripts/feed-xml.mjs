// XML checks of the built site for scripts/check-feeds.mjs (#27): the feed and the sitemaps parse, and the sitemap lists
// every published post and no other. The *Errors functions return a list of errors, empty when all is well.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { XMLParser, XMLValidator } from 'fast-xml-parser';

const ORIGIN = 'https://cxbyte.com';
// A post page, not /blog/ itself or a tag page.
const POST = new RegExp(`^${ORIGIN}/blog/(?!tags/)([^/]+)/$`);

export function xmlErrors(name, text) {
  if (!text.trim()) return [`${name} is empty`];
  const r = XMLValidator.validate(text);
  return r === true ? [] : [`${name} is not well-formed XML: ${r.err.msg} (line ${r.err.line})`];
}

// The items of an RSS feed by address: Map(link -> full text, as escaped in the file). The address comes from the
// item's own <link>: other posts mention it in their text.
export function rssItems(text) {
  const parser = new XMLParser({ isArray: (tag) => tag === 'item', parseTagValue: false, processEntities: false });
  const items = parser.parse(text).rss?.channel?.item ?? [];
  return new Map(items.map((i) => [i.link, i['content:encoded'] ?? '']));
}

// The <loc> addresses of a sitemap (<urlset><url>) or of a sitemap index (<sitemapindex><sitemap>).
export function locs(text, root, entry) {
  const parser = new XMLParser({ isArray: (tag) => tag === entry, parseTagValue: false });
  const entries = parser.parse(text)[root]?.[entry] ?? [];
  return entries.map((e) => e?.loc).filter((l) => typeof l === 'string');
}

export async function sitemapErrors(dist, slugs) {
  const errors = [];
  const read = async (name) => {
    let text;
    try {
      text = await readFile(path.join(dist, name), 'utf8');
    } catch {
      errors.push(`${name} was not built`);
      return '';
    }
    const bad = xmlErrors(name, text);
    errors.push(...bad);
    return bad.length ? '' : text;
  };

  const index = await read('sitemap-index.xml');
  if (!index) return errors;
  const maps = locs(index, 'sitemapindex', 'sitemap');
  if (maps.length === 0) errors.push('sitemap-index.xml lists no sitemaps');
  const pages = [];
  for (const url of maps) {
    const name = url.startsWith(`${ORIGIN}/`) ? url.slice(ORIGIN.length + 1) : '';
    if (!/^[\w-]+\.xml$/.test(name)) {
      errors.push(`sitemap-index.xml: ${url} is not a sitemap of ${ORIGIN}`);
      continue;
    }
    const text = await read(name);
    if (text) pages.push(...locs(text, 'urlset', 'url'));
  }
  if (errors.length) return errors; // a list with holes would only repeat the cause for every post

  const listed = pages.map((p) => p.match(POST)?.[1]).filter(Boolean);
  for (const slug of slugs) if (!listed.includes(slug)) errors.push(`the sitemap does not list ${slug}`);
  for (const slug of listed) if (!slugs.includes(slug)) errors.push(`the sitemap lists /blog/${slug}/, which is not a published post`);
  return errors;
}
