import test from 'node:test';
import assert from 'node:assert/strict';
import { TOC_MIN_SECTIONS, TOC_MIN_WORDS, WORDS_PER_MINUTE, countWords, readingMinutes, tocEntries } from '../src/lib/reading.mjs';

const words = (n) => 'word '.repeat(n);
const sections = (n) => Array.from({ length: n }, (_, i) => ({ depth: 2, slug: `s${i}`, text: `S ${i}` }));

test('words: code blocks, images, tags and comments do not count, link text and inline code do', () => {
  assert.equal(countWords('<h2 id="two-words">Two words</h2><p>One <a href="https://example.com/a">link text</a> and <code>code</code>.</p>'), 7);
  assert.equal(countWords('<p>before</p><pre class="astro-code" tabindex="0"><code><span>npm run build</span></code></pre><p>after <img src="/x.svg" alt="a > b, long text"> <!-- note --></p>'), 2);
  assert.equal(countWords('<ul><li>item<pre><code>code here</code></pre></li></ul><p>and the prose after it</p>'), 6);
  assert.equal(countWords('<table><tr><th>a</th><th>b</th></tr></table>'), 2);
});

test('reading time: rounded to minutes, never zero', () => {
  assert.equal(readingMinutes(''), 1);
  assert.equal(readingMinutes(words(WORDS_PER_MINUTE * 7 + 20)), 7);
});

test('contents: only ## headings, and only in a long post with enough sections', () => {
  const long = words(TOC_MIN_WORDS);
  const headings = [...sections(TOC_MIN_SECTIONS), { depth: 3, slug: 'sub', text: 'Sub' }, { depth: 2, slug: 'footnote-label', text: 'Footnotes' }];
  assert.deepEqual(tocEntries(long, headings), sections(TOC_MIN_SECTIONS));
  assert.deepEqual(tocEntries(words(TOC_MIN_WORDS - 1), headings), []);
  assert.deepEqual(tocEntries(long, sections(TOC_MIN_SECTIONS - 1)), []);
});
