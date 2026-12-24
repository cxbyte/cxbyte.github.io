import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { rssItems, sitemapErrors, xmlErrors } from './feed-xml.mjs';

const index = (...names) =>
  `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${names.map((n) => `<sitemap><loc>https://cxbyte.com/${n}</loc></sitemap>`).join('')}</sitemapindex>`;
const urls = (...pages) =>
  `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages.map((p) => `<url><loc>https://cxbyte.com${p}</loc></url>`).join('')}</urlset>`;

async function errorsFor(t, files, slugs = ['a', 'b']) {
  const dir = mkdtempSync(path.join(tmpdir(), 'sitemap-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) writeFileSync(path.join(dir, name), text);
  return sitemapErrors(dir, slugs);
}

test('a sitemap with every post passes, also split over two files', async (t) => {
  assert.deepEqual(await errorsFor(t, {
    'sitemap-index.xml': index('sitemap-0.xml', 'sitemap-1.xml'),
    'sitemap-0.xml': urls('/', '/blog/', '/blog/tags/', '/blog/tags/x/', '/blog/a/'),
    'sitemap-1.xml': urls('/blog/b/'),
  }), []);
});

test('one sitemap with one page is read too', async (t) => {
  assert.deepEqual(await errorsFor(t, { 'sitemap-index.xml': index('sitemap-0.xml'), 'sitemap-0.xml': urls('/blog/a/') }, ['a']), []);
});

test('a dropped post fails, and so does a page of a post that is not published', async (t) => {
  assert.deepEqual(await errorsFor(t, { 'sitemap-index.xml': index('sitemap-0.xml'), 'sitemap-0.xml': urls('/blog/a/', '/blog/draft/') }), [
    'the sitemap does not list b',
    'the sitemap lists /blog/draft/, which is not a published post',
  ]);
});

test('missing, broken and foreign sitemaps fail', async (t) => {
  assert.deepEqual(await errorsFor(t, {}), ['sitemap-index.xml was not built']);
  assert.deepEqual(await errorsFor(t, { 'sitemap-index.xml': index('sitemap-0.xml') }), ['sitemap-0.xml was not built']);
  assert.match((await errorsFor(t, { 'sitemap-index.xml': index('sitemap-0.xml'), 'sitemap-0.xml': '<urlset><url></urlset>' }))[0], /^sitemap-0\.xml is not well-formed XML/);
  assert.deepEqual(await errorsFor(t, { 'sitemap-index.xml': index() }, []), ['sitemap-index.xml lists no sitemaps']);
  const other = index('sitemap-0.xml').replace('https://cxbyte.com/', 'https://other.example/');
  assert.match((await errorsFor(t, { 'sitemap-index.xml': other }))[0], /is not a sitemap of https:\/\/cxbyte\.com/);
});

test('an RSS item is found by its own link, not by a mention in another post', () => {
  const item = (slug, text) => `<item><title>T</title><link>https://cxbyte.com/blog/${slug}/</link><content:encoded>${text}</content:encoded></item>`;
  const feed = (...items) => `<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Blog</title><link>https://cxbyte.com/</link>${items.join('')}</channel></rss>`;
  const mention = '&lt;a href=&quot;https://cxbyte.com/blog/b/&quot;&gt;b&lt;/a&gt;';
  const one = rssItems(feed(item('a', mention)));
  assert.deepEqual([...one.keys()], ['https://cxbyte.com/blog/a/']);
  assert.equal(one.get('https://cxbyte.com/blog/a/'), mention);
  assert.equal(rssItems(feed(item('a', 'x'), item('b', '<![CDATA[<p>y</p>]]>'))).get('https://cxbyte.com/blog/b/'), '<p>y</p>');
  assert.equal(rssItems(feed()).size, 0);
});

test('XML that a feed reader would refuse is reported', () => {
  assert.deepEqual(xmlErrors('rss.xml', '<rss version="2.0"><channel><title>A &amp; B</title><x><![CDATA[a & <b>]]></x></channel></rss>'), []);
  for (const bad of ['', '<rss><channel></rss>', '<rss><title>A & B</title></rss>', '<rss version=2></rss>']) {
    assert.equal(xmlErrors('rss.xml', bad).length, 1, bad);
  }
});
