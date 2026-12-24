import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { codeBlocks, listBlocks } from './code-blocks.mjs';

const src = (...lines) => lines.join('\n');

test('backtick and tilde fences, with the line of the opening fence', () => {
  assert.deepEqual(codeBlocks(src('Text', '', '```json', '{', '}', '```', '', '~~~yaml', 'a: 1', '~~~')), [
    { line: 3, lang: 'json', text: '{\n}' },
    { line: 8, lang: 'yaml', text: 'a: 1' },
  ]);
});

test('a longer fence holds shorter ones, a tilde fence holds backticks', () => {
  assert.deepEqual(codeBlocks(src('````md', '```js', 'x', '```', '````')), [{ line: 1, lang: 'md', text: '```js\nx\n```' }]);
  assert.deepEqual(codeBlocks(src('~~~md', '```js', '```', '~~~')), [{ line: 1, lang: 'md', text: '```js\n```' }]);
});

test('the language is the first word of the info string, in lower case', () => {
  const lang = (info) => codeBlocks(src('```' + info, 'x', '```'))[0].lang;
  assert.equal(lang('Go title="main.go" {1,3}'), 'go');
  assert.equal(lang('  sh  '), 'sh');
  assert.equal(lang('js&#10;::error::x'), 'js');
  assert.equal(lang(''), '');
});

test('blocks inside lists and quotes lose the indentation of their container only', () => {
  const list = src('1. Step one:', '', '   ```sh', '   if true; then', '     echo hi', '   fi', '   ```', '', '   - nested', '', '     ~~~go', '     x := 1', '     ~~~');
  assert.deepEqual(codeBlocks(list), [
    { line: 3, lang: 'sh', text: 'if true; then\n  echo hi\nfi' },
    { line: 11, lang: 'go', text: 'x := 1' },
  ]);
  assert.deepEqual(codeBlocks(src('- ```js', '  let x', '  ```')), [{ line: 1, lang: 'js', text: 'let x' }]);
  assert.deepEqual(codeBlocks(src('> ```js', '> let x', '> ```')), [{ line: 1, lang: 'js', text: 'let x' }]);
});

test('front matter counts in the line numbers but holds no blocks', () => {
  const post = src('---', 'title: "```js"', 'draft: false', '---', '', '```js', 'let é = "😀"', '```', '', '```ts', 'let y', '```');
  assert.deepEqual(codeBlocks(post).map((b) => [b.line, b.lang]), [[6, 'js'], [10, 'ts']]);
});

test('indented code, inline code and a fence in an HTML comment are not blocks', () => {
  assert.deepEqual(codeBlocks(src('Text', '', '    ```js', '    x', '', 'Use ```` ```js ```` here.', '', '<!--', '```js', 'x', '```', '-->')), []);
  assert.deepEqual(codeBlocks(src('- item', '', '      ```js', '      x')), []);
});

test('the skip comment marks the block right below it, and no other', () => {
  const skipped = (...lines) => codeBlocks(src(...lines)).map((b) => b.skip === true);
  const fence = ['```js', 'x', '```'];
  const marker = '<!-- code-check: skip -->';
  assert.deepEqual(skipped(marker, ...fence, '', ...fence), [true, false]);
  assert.deepEqual(skipped('Text', '', '<!--code-check:skip-->', ...fence), [true]);
  assert.deepEqual(skipped('1. Step', '', `   ${marker}`, '   ```js', '   x', '   ```'), [true]);
  assert.deepEqual(skipped(marker, '', ...fence), [false], 'a blank line between');
  assert.deepEqual(skipped('<!-- code-check: skip this -->', ...fence), [false]);
  assert.deepEqual(skipped('````md', marker, '```js', '```', '````'), [false], 'a marker shown as an example');
});

test('empty, unclosed, CRLF and CR blocks', () => {
  assert.deepEqual(codeBlocks(src('```sh', '```')), [{ line: 1, lang: 'sh', text: '' }]);
  assert.deepEqual(codeBlocks(src('```sh', 'echo hi')), [{ line: 1, lang: 'sh', text: 'echo hi' }]);
  assert.deepEqual(codeBlocks('Text\r\n\r\n```sh\r\na\r\nb\r\n```\r\n'), [{ line: 3, lang: 'sh', text: 'a\nb' }]);
  assert.deepEqual(codeBlocks('old\rmac line\n\n```json\n{\n```\n'), [{ line: 4, lang: 'json', text: '{' }]);
});

test('listBlocks reads every post of the folders, without the templates', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'code-blocks-'));
  try {
    await mkdir(path.join(dir, 'sub'));
    const block = src('```js', 'x', '```');
    for (const f of ['b.md', 'a.mdx', '_template.md', 'notes.txt', 'sub/c.md']) await writeFile(path.join(dir, f), block);
    const files = (await listBlocks([dir])).map((b) => path.relative(dir, b.file));
    assert.deepEqual(files, ['a.mdx', 'b.md', path.join('sub', 'c.md')]);
    assert.equal((await listBlocks([path.join(dir, 'b.md')])).length, 1);
    await assert.rejects(listBlocks([path.join(dir, 'missing')]));
  } finally {
    await rm(dir, { recursive: true });
  }
});
