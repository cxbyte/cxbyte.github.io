import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { anchor, argumentText, countTools, summary, toolsMarkdown } from '../src/lib/hub-tools.mjs';

const doc = {
  version: 'v1.2.3',
  services: [
    { title: 'Apple Notes', tools: [{ name: 'find', text: 'Finds a note.', read_only: true, arguments: [{ name: 'word', type: 'string', required: true }, { name: 'limit', type: 'integer', required: false }] }] },
    { title: 'DEV Community', tools: [{ name: 'draft', text: 'Keeps a draft.', read_only: false, arguments: [] }] },
  ],
};

test('the Markdown has every service, tool and argument', () => {
  const md = toolsMarkdown(doc, 'https://cxbyte.com/projects/mcp-hub/tools/');
  assert.match(md, /^# Tools of mcp-hub\n/);
  assert.match(md, /Release: v1\.2\.3 /);
  assert.match(md, /2 tools in 2 services shown here, from release v1\.2\.3\./);
  assert.match(md, /## Apple Notes\n\n- `find` \(read-only\): Finds a note\.\n {2}- `word`: string\n {2}- `limit`: integer, optional\n/);
  assert.match(md, /## DEV Community\n\n- `draft` \(can write\): Keeps a draft\.\n/);
});

test('one tool and one service are not plural', () => {
  assert.equal(summary({ version: 'v1', services: [doc.services[0]] }), '1 tool in 1 service shown here, from release v1.');
});

test('anchors are plain and argument texts say what is optional', () => {
  assert.equal(anchor('DEV Community'), 'dev-community');
  assert.equal(argumentText({ type: 'string or null', required: false }), 'string or null, optional');
});

test('the data file has the form that the page reads, with one anchor per service', async () => {
  const real = JSON.parse(await readFile(new URL('../src/data/mcp-hub-tools.json', import.meta.url), 'utf8'));
  assert.match(real.version, /^v\d+\.\d+\.\d+$/);
  assert.ok(countTools(real) > 0);
  assert.equal(new Set(real.services.map((s) => anchor(s.title))).size, real.services.length);
  for (const t of real.services.flatMap((s) => s.tools)) {
    assert.equal(typeof t.name, 'string');
    assert.equal(typeof t.text, 'string');
    assert.equal(typeof t.read_only, 'boolean');
    assert.ok(Array.isArray(t.arguments));
  }
});
