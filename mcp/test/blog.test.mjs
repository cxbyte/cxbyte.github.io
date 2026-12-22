import test from 'node:test';
import assert from 'node:assert/strict';
import { getPost, loadFeed, searchPosts, siteFetcher, slugOf } from '../blog.mjs';
import { fakeSite, feed } from './fixtures.mjs';

test('search ranks title over text and returns a snippet', () => {
  const r = searchPosts(feed.items, 'hub');
  assert.equal(r[0].slug, 'private-mcp-hub');
  assert.equal(r.length, 2); // "A hub of agents" also mentions it, in the text only
  assert.ok(r[0].score > r[1].score);
  assert.match(r[0].snippet, /Cloudflare/);
  assert.deepEqual(r[0].tags, ['mcp', 'go']);
});

test('search: tags count, no match gives nothing, junk query gives nothing, limit is capped', () => {
  assert.equal(searchPosts(feed.items, 'ai-agents')[0].slug, 'agent-review-bottleneck');
  assert.deepEqual(searchPosts(feed.items, 'kubernetes'), []);
  assert.deepEqual(searchPosts(feed.items, ' ! ? '), []);
  assert.equal(searchPosts(feed.items, 'hub', 1).length, 1);
});

test('get_post returns the site Markdown', async () => {
  const { fetchText } = fakeSite();
  const p = await getPost(fetchText, await loadFeed(fetchText), 'private-mcp-hub');
  assert.match(p.markdown, /^# A private MCP hub/);
  assert.equal(p.url, 'https://cxbyte.com/blog/private-mcp-hub/');
});

test('get_post falls back to the feed text when the .md is missing', async () => {
  const { fetchText } = fakeSite();
  const p = await getPost(fetchText, await loadFeed(fetchText), 'agent-review-bottleneck');
  assert.match(p.markdown, /Producing work is no longer the limit/);
});

test('get_post rejects bad slugs and unknown posts without asking the site for them', async () => {
  const { fetchText, asked } = fakeSite();
  const items = await loadFeed(fetchText);
  for (const bad of ['../../etc/passwd', 'a/b', 'UPPER', '', 'x'.repeat(200), 'https://evil.example/x']) {
    await assert.rejects(getPost(fetchText, items, bad), /slug must be/);
  }
  await assert.rejects(getPost(fetchText, items, 'nope'), /no post with slug/);
  assert.deepEqual(asked, ['/feed.json']); // only the feed was read
});

test('siteFetcher stays on the configured origin and surfaces errors', async () => {
  const f = siteFetcher('https://cxbyte.com', async (url) => ({ ok: true, status: 200, text: async () => `got ${url}` }));
  assert.equal(await f('/feed.json'), 'got https://cxbyte.com/feed.json');
  await assert.rejects(f('https://evil.example/feed.json'), /outside the site/);
  const down = siteFetcher('https://cxbyte.com', async () => ({ ok: false, status: 503, text: async () => '' }));
  await assert.rejects(down('/feed.json'), /503/);
});

test('slugOf', () => assert.equal(slugOf({ url: 'https://cxbyte.com/blog/x-y/' }), 'x-y'));
