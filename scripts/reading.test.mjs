import test from 'node:test';
import assert from 'node:assert/strict';
import { TOC_MIN_SECTIONS, TOC_MIN_WORDS, WORDS_PER_MINUTE, countWords, readingMinutes, tocEntries } from '../src/lib/reading.mjs';

const words = (n) => 'word '.repeat(n);
const sections = (n) => Array.from({ length: n }, (_, i) => ({ depth: 2, slug: `s${i}`, text: `S ${i}` }));

test('words: code blocks, images, link addresses and comments do not count, link text and inline code do', () => {
  assert.equal(countWords('## Two words\n\nOne [link text](https://example.com/a) and `code`.'), 7);
  assert.equal(countWords('before\n\n```sh\nnpm run build\n```\n\nafter ![a long alt text](/x.svg) <!-- note to self -->'), 2);
  assert.equal(countWords('a\n\n````md\n```js\nx\n```\n````\n\nb'), 2);
  assert.equal(countWords('1. item\n   ~~~\n   code here\n   ~~~\n'), 2);
  assert.equal(countWords('| a | b |\n| --- | --- |\n'), 2);
});

test('reading time: rounded to minutes, never zero', () => {
  assert.equal(readingMinutes(''), 1);
  assert.equal(readingMinutes(words(WORDS_PER_MINUTE * 7 + 20)), 7);
});

test('contents: only ## headings, and only in a long post with enough sections', () => {
  const long = words(TOC_MIN_WORDS);
  const headings = [...sections(TOC_MIN_SECTIONS), { depth: 3, slug: 'sub', text: 'Sub' }];
  assert.deepEqual(tocEntries(long, headings), sections(TOC_MIN_SECTIONS));
  assert.deepEqual(tocEntries(words(TOC_MIN_WORDS - 1), headings), []);
  assert.deepEqual(tocEntries(long, sections(TOC_MIN_SECTIONS - 1)), []);
});
