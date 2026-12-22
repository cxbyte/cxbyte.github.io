import test from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createServer } from '../server.mjs';
import { fakeSite } from './fixtures.mjs';

async function connect(site) {
  const server = createServer(site.fetchText);
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(a), client.connect(b)]);
  return client;
}

test('exactly two tools, both read-only', async () => {
  const client = await connect(fakeSite());
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), ['get_post', 'search_posts']);
  for (const t of tools) assert.equal(t.annotations.readOnlyHint, true);
});

test('search_posts and get_post through the protocol', async () => {
  const client = await connect(fakeSite());
  const s = await client.callTool({ name: 'search_posts', arguments: { query: 'private hub' } });
  assert.equal(JSON.parse(s.content[0].text)[0].slug, 'private-mcp-hub');
  const g = await client.callTool({ name: 'get_post', arguments: { slug: 'private-mcp-hub' } });
  assert.match(JSON.parse(g.content[0].text).markdown, /^# A private MCP hub/);
});

test('errors come back as tool errors, not crashes', async () => {
  const client = await connect(fakeSite());
  const bad = await client.callTool({ name: 'get_post', arguments: { slug: '../x' } });
  assert.equal(bad.isError, true);
  const down = await connect(fakeSite({ feedBody: 'not json' }));
  const r = await down.callTool({ name: 'search_posts', arguments: { query: 'hub' } });
  assert.equal(r.isError, true);
});
