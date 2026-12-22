import test from 'node:test';
import assert from 'node:assert/strict';
import { lintPost, checkBuilt } from './check-posts.mjs';

const good = `---
title: A post
description: A short summary.
pubDate: 2026-12-19T09:00:00-08:00 # Pacific time
tags: [go, ai-agents]
draft: false
---

Text with a [reference](https://example.com/a) and ![a chart](/chart.png).

\`\`\`sh
curl http://localhost:8765/status
\`\`\`
`;
const lint = (src, name = 'a-post.md') => lintPost(name, src);
const has = (r, re) => r.errors.some((e) => re.test(e));

test('a good post passes', () => assert.deepEqual(lint(good).errors, []));

test('front matter problems', () => {
  assert.ok(has(lint('no front matter'), /front matter/));
  assert.ok(has(lint(good.replace('title: A post', 'title:')), /title/));
  assert.ok(has(lint(good.replace('description: A short summary.', 'description:')), /description is empty/));
  assert.ok(has(lint(good.replace(/pubDate:.*/, 'pubDate: soon')), /pubDate/));
  assert.ok(has(lint(good.replace('tags: [go, ai-agents]', 'tags: []')), /at least one tag/));
  assert.ok(has(lint(good.replace('tags: [go, ai-agents]', 'tags: [Go Lang]')), /kebab-case/));
  assert.ok(has(lint(good.replace('tags: [go, ai-agents]', 'tags: [go, go]')), /twice/));
  assert.ok(has(lint(good.replace('draft: false', '')), /draft/));
  assert.ok(has(lint(good, 'My Post.md'), /slug/));
});

test('long description only warns', () => {
  const r = lint(good.replace('A short summary.', 'x'.repeat(320)));
  assert.deepEqual(r.errors, []);
  assert.equal(r.warnings.length, 1);
});

test('images need alt text, links need https', () => {
  assert.ok(has(lint(good + '\n![](/x.png)\n'), /no alt text/));
  assert.ok(has(lint(good + '\n[old](http://example.com)\n'), /http:\/\//));
  assert.ok(has(lint(good + '\n[x]()\n'), /empty URL/));
  assert.ok(has(lint(good + '\n[x](https://localhost:3000/a)\n'), /local machine/));
  assert.equal(lint(good + '\n[here](https://example.com)\n').warnings.length, 1);
});

test('personal data', () => {
  assert.ok(has(lint(good + '\nWrite to jane.doe@gmail.com\n'), /email/));
  assert.deepEqual(lint(good + '\nWrite to user@example.com\n').errors, []);
  assert.ok(has(lint(good + '\nCall +1 415 555 0134\n'), /phone/));
  assert.deepEqual(lint(good + '\nIn 2026-12-20T09:47:07-08:00 about 43,000 agents ran, 5300 people\n').errors, []);
  assert.ok(has(lint(good + '\nSaved to /Users/jane/notes\n'), /home-directory/));
  assert.ok(has(lint(good + '\nThe NAS is at 192.168.1.20\n'), /private network/));
  assert.ok(has(lint(good + '\nhttps://mac.tail1234.ts.net/x\n'), /Tailscale/));
});

test('built page', () => {
  const html = (over = {}) => `<link rel="canonical" href="${over.canon ?? 'https://cxbyte.com/blog/a-post/'}">
<meta name="description" content="${over.desc ?? 'd'}"><meta property="og:title" content="t">
<meta property="og:image" content="${over.og ?? 'https://cxbyte.com/og/a-post.png'}">`;
  assert.deepEqual(checkBuilt('a-post', html(), () => true), []);
  assert.ok(checkBuilt('a-post', html({ canon: 'https://cxbyte.com/blog/other/' }), () => true).some((e) => /canonical/.test(e)));
  assert.ok(checkBuilt('a-post', html({ desc: '' }), () => true).some((e) => /description/.test(e)));
  assert.ok(checkBuilt('a-post', html(), () => false).some((e) => /was not built/.test(e)));
  assert.ok(checkBuilt('a-post', html({ og: 'https://elsewhere.test/a.png' }), () => true).some((e) => /not on/.test(e)));
});
