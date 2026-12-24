import test from 'node:test';
import assert from 'node:assert/strict';
import { problemLine, sitePaths } from './check-width.mjs';

test('built files become site paths, other files are left out', () => {
  assert.deepEqual(sitePaths(['index.html', 'blog/index.html', 'blog/a-post/index.html', '404.html', 'rss.xml', 'blog/a-post.md']), ['/', '/404.html', '/blog/', '/blog/a-post/']);
});

test('a problem names the page, both widths and what sticks out', () => {
  const p = { path: '/blog/x/', width: 390, pageWidth: 509, culprits: [{ tag: 'code', text: 'https://example.com/long', right: 509 }] };
  assert.equal(problemLine(p), '/blog/x/ is 509 px wide on a 390 px screen: <code> "https://example.com/long" ends at 509 px');
  assert.equal(problemLine({ ...p, culprits: [] }), '/blog/x/ is 509 px wide on a 390 px screen');
});
