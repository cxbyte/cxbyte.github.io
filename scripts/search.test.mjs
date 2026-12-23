// Tests of the site search (#48): src/lib/search.mjs (index + ranking) and scripts/check-search.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plainText, indexEntry, postDate, fold, terms, searchEntries, snippet } from '../src/lib/search.mjs';
import { checkIndex, checkPages } from './check-search.mjs';

const md = `Intro with a [link to the hub](https://example.com/hub) and ![a diagram](/arch.png).

## A heading

- **bold** item and *emphasis* and \`inline code\`
- [ ] a task

> a quote

\`\`\`go
func main() { fmt.Println("hello") }
\`\`\`

| a | b |
| --- | --- |
| one | two |

<details>raw html</details>
`;

test('plainText keeps readable text and drops markup', () => {
  const t = plainText(md);
  for (const s of ['link to the hub', 'a diagram', 'A heading', 'bold item and emphasis and inline code', 'a task', 'a quote', 'fmt.Println("hello")', 'one two', 'raw html']) {
    assert.ok(t.includes(s), `missing: ${s} in ${t}`);
  }
  for (const s of ['https://example.com', '/arch.png', '##', '**', '```', '<details>', '---', '|']) {
    assert.ok(!t.includes(s), `left in: ${s}`);
  }
  assert.equal(plainText(undefined), '');
});

test('indexEntry builds a post entry', () => {
  const e = indexEntry({ id: 'my-post', title: 'My post', description: 'About it', pubDate: new Date('2026-12-19T17:00:00Z'), tags: ['go'], body: '# Hi\n\nBody **text**' });
  assert.deepEqual(e, { url: '/blog/my-post/', title: 'My post', description: 'About it', date: '2026-12-19', dateLabel: 'Dec 19, 2026', tags: ['go'], text: 'Hi Body text' });
});

test('post dates are in Pacific time, like the blog list', () => {
  // Evening in California is already the next day in UTC: the index keeps the author's day.
  assert.deepEqual(postDate(new Date('2026-12-19T17:08:00-08:00')), { date: '2026-12-19', dateLabel: 'Dec 19, 2026' });
  assert.deepEqual(postDate('2026-12-20T01:08:00Z'), { date: '2026-12-19', dateLabel: 'Dec 19, 2026' });
  // A date written without a time (YAML: midnight UTC) stays that calendar day, not the evening before.
  assert.deepEqual(postDate(new Date('2026-12-19')), { date: '2026-12-19', dateLabel: 'Dec 19, 2026' });
  assert.deepEqual(postDate('soon'), { date: '', dateLabel: '' });
});

test('fold is case- and accent-insensitive and keeps string length', () => {
  assert.equal(fold('Café ÉLAN'), 'cafe elan');
  assert.equal(fold('Привет Ёж'), 'привет еж');
  for (const s of ['Café', 'İstanbul', 'Straße', 'ﬁle', 'Привет']) assert.equal(fold(s).length, s.normalize('NFC').length, s);
});

test('terms: distinct words, short ones dropped unless alone', () => {
  assert.deepEqual(terms('  MCP hub, mcp!  '), ['mcp', 'hub']);
  assert.deepEqual(terms('a go'), ['go']);
  assert.deepEqual(terms('x'), ['x']);
  assert.deepEqual(terms('   '), []);
});

const entries = [
  { url: '/blog/hub/', title: 'A private MCP hub', description: 'Telegram and Notes for Claude', date: '2026-12-19', tags: ['mcp', 'go'], text: 'I wanted Claude to read Telegram. The hub is written in Go and runs on my Mac.' },
  { url: '/blog/agents/', title: 'Agents that act for you', description: 'Who approves what', date: '2026-12-20', tags: ['ai-agents'], text: 'Agents send mail and book tables. The MCP hub from the first post is read-only.' },
  { url: '/blog/mac/', title: 'A Mac server with the lid closed', description: 'Amphetamine and launchd', date: '2026-12-22', tags: ['macos'], text: 'Keep a MacBook awake with the lid closed for Claude Code sessions.' },
];

test('search: every term must match, title ranks above text', () => {
  assert.deepEqual(searchEntries(entries, 'mcp hub').map((r) => r.entry.url), ['/blog/hub/', '/blog/agents/']);
  assert.deepEqual(searchEntries(entries, 'telegram hub').map((r) => r.entry.url), ['/blog/hub/']);
  assert.deepEqual(searchEntries(entries, 'lid').map((r) => r.entry.url), ['/blog/mac/']);
  assert.deepEqual(searchEntries(entries, 'nothing-like-this'), []);
  assert.deepEqual(searchEntries(entries, ''), []);
});

test('search: prefixes, case and tags; ties go to the newer post', () => {
  assert.deepEqual(searchEntries(entries, 'AGENT').map((r) => r.entry.url), ['/blog/agents/']);
  assert.deepEqual(searchEntries(entries, 'macos').map((r) => r.entry.url), ['/blog/mac/']);
  const tie = [{ ...entries[2], url: '/blog/old/', date: '2026-01-01' }, entries[2]];
  assert.deepEqual(searchEntries(tie, 'lid').map((r) => r.entry.url), ['/blog/mac/', '/blog/old/']);
  assert.equal(searchEntries(entries, 'claude', 1).length, 1);
});

test('snippet marks the matched words around the first hit', () => {
  const text = 'word '.repeat(100) + 'The Telegram hub is here. ' + 'tail '.repeat(100);
  const parts = snippet(text, ['telegram', 'hub']);
  assert.equal(parts[0].text, '…');
  assert.equal(parts.at(-1).text, '…');
  assert.deepEqual(parts.filter((p) => p.hit).map((p) => p.text), ['Telegram', 'hub']);
  assert.ok(parts.map((p) => p.text).join('').length < 200);
  const plain = snippet('Short text', ['zzz']);
  assert.deepEqual(plain, [{ text: 'Short text', hit: false }]);
  assert.deepEqual(snippet('Café au lait', ['cafe']).filter((p) => p.hit).map((p) => p.text), ['Café']);
});

const goodIndex = (posts) => JSON.stringify({ version: 1, posts });
const post = (slug) => ({ url: `/blog/${slug}/`, title: slug, date: '2026-12-19', tags: [], description: '', text: 'x'.repeat(300) });

test('checkIndex', () => {
  assert.deepEqual(checkIndex(goodIndex([post('a'), post('b')]), ['a', 'b']), []);
  assert.match(checkIndex(goodIndex([post('a')]), ['a', 'b']).join('\n'), /post b is not in the index/);
  assert.match(checkIndex(goodIndex([post('a'), post('d')]), ['a'], ['d']).join('\n'), /draft d must not be/);
  assert.match(checkIndex(goodIndex([{ ...post('a'), text: 'see [x](https://e.com)' + 'y'.repeat(300) }]), ['a']).join('\n'), /link syntax/);
  assert.match(checkIndex(goodIndex([{ ...post('a'), text: 'short' }]), ['a']).join('\n'), /almost no text/);
  assert.match(checkIndex('not json', ['a']).join('\n'), /not valid JSON/);
});

test('checkPages', () => {
  const form = '<form class="search-form" role="search" action="/search/" method="get"><input name="q"></form>';
  const page = `${form}<script type="module">fetch("/search-index.json")</script>`;
  assert.deepEqual(checkPages(page, form), []);
  assert.match(checkPages(page.replace('fetch', 'localStorage;fetch'), form).join('\n'), /storage/);
  assert.match(checkPages(page, '<p>no form</p>').join('\n'), /\/blog\/ has no search form/);
  assert.match(checkPages('<p></p>', form).join('\n'), /no search form[\s\S]*does not load/);
});
