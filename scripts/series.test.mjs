import test from 'node:test';
import assert from 'node:assert/strict';
import { previousInSeries } from '../src/lib/series.mjs';

const post = (id, ...tags) => ({ id, tags });
const slugsOf = (p) => p.tags;
// Newest first, with other posts in between.
const posts = [post('devlog-3', 'devlog'), post('essay', 'ai'), post('devlog-2', 'devlog', 'ai'), post('devlog-1', 'devlog'), post('old', 'ai')];
const previous = (id) => previousInSeries(posts, posts.find((p) => p.id === id), slugsOf);

test('a devlog post links the devlog before it, over the other posts', () => {
  assert.deepEqual(previous('devlog-3'), [{ label: 'Previous devlog', post: posts[2] }]);
  assert.deepEqual(previous('devlog-2'), [{ label: 'Previous devlog', post: posts[3] }]);
});

test('the first devlog and posts outside the series link nothing', () => {
  assert.deepEqual(previous('devlog-1'), []);
  assert.deepEqual(previous('essay'), []);
});
