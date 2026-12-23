import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { checkBuiltCase, frontLinks, headings, lintCaseStudy } from './check-case-studies.mjs';

const good = `---
title: A hub for personal data
description: A short summary.
pubDate: 2026-12-23T09:00:00-08:00 # Pacific time
project: mcp-hub
stack: [Go]
links:
  - { title: "Project page", url: /projects/mcp-hub/ }
  - { title: "Code", url: https://github.com/example/repo }
draft: false
---

Intro.

## Problem

Text.

## How it works

![Diagram: client, hub, sources](./a-case/diagram.svg)

## Approach

Text with a [reference](https://example.com/a).

## Result

Text.
`;
const opts = { exists: () => true, projects: ['mcp-hub', 'avatar'] };
const lint = (src, name = 'a-case.md', o = opts) => lintCaseStudy(name, src, o);
const has = (r, re) => r.errors.some((e) => re.test(e));

test('a good case study passes', () => assert.deepEqual(lint(good).errors, []));

test('the template passes', () => {
  const src = readFileSync(new URL('../src/content/case-studies/_template.md', import.meta.url), 'utf8');
  const r = lintCaseStudy('_template.md', src, { exists: (rel) => rel === './_template/diagram.svg', projects: [] });
  assert.deepEqual(r.errors, []);
});

test('sections: all four, in order, nothing reserved', () => {
  assert.ok(has(lint(good.replace('## Approach', '## Design')), /missing section "## Approach"/));
  assert.ok(has(lint(good.replace('## Problem\n\nText.\n\n', '').replace('## Result', '## Problem\n\nx\n\n## Result')), /out of order/));
  assert.ok(has(lint(good + '\n## Links\n\n- x\n'), /remove "## Links"/));
  assert.ok(has(lint(good + '\n## Result\n\nAgain.\n'), /repeated/));
  assert.ok(has(lint(good.replace('Intro.', '# Title')), /level-1 heading/));
  assert.deepEqual(lint(good + '\n```md\n## Links\n```\n').errors, []);
});

test('the diagram', () => {
  assert.ok(has(lint(good.replace('![Diagram: client, hub, sources](./a-case/diagram.svg)', 'No picture.')), /needs a diagram/));
  assert.ok(has(lint(good, 'a-case.md', { ...opts, exists: () => false }), /does not exist/));
  assert.ok(has(lint(good.replace('![Diagram: client, hub, sources]', '![]')), /no alt text/));
});

test('front matter', () => {
  assert.ok(has(lint(good.replace('project: mcp-hub', 'project: nope')), /not a page/));
  assert.ok(has(lint(good.replace(/links:\n(  - .*\n)+/, '')), /at least one entry under links/));
  assert.ok(has(lint(good.replace('url: /projects/mcp-hub/', 'url: http://example.com')), /http:\/\//));
  assert.ok(has(lint(good.replace('draft: false', '')), /draft/));
  assert.ok(has(lint(good.replace('description: A short summary.', 'description:')), /description is empty/));
  assert.ok(has(lint(good, 'My Case.md'), /slug/));
  assert.deepEqual(frontLinks(good), ['/projects/mcp-hub/', 'https://github.com/example/repo']);
});

test('personal data is caught as in posts', () => {
  assert.ok(has(lint(good + '\nWrite to jane.doe@gmail.com\n'), /email/));
  assert.ok(has(lint(good + '\nThe hub is at 192.168.1.20\n'), /private network/));
});

test('headings skip fenced code', () => {
  assert.deepEqual(headings('## A\n```\n## B\n```\n## C\n').map((h) => h.text), ['A', 'C']);
});

test('built page', () => {
  const page = (over = {}) => `<link rel="canonical" href="${over.canon ?? 'https://cxbyte.com/case-studies/a-case/'}">
<meta name="description" content="d"><meta property="og:title" content="t">
<meta property="og:image" content="https://cxbyte.com/og/case-studies/a-case.png">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Article"}</script>
${over.h2 ?? '<h2 id="problem">Problem</h2><h2>How it works</h2><img alt="Diagram" src="/_astro/d.svg"><h2>Approach</h2><h2>Result</h2><h2 data-x>Links</h2>'}`;
  assert.deepEqual(checkBuiltCase('a-case', page(), () => true), []);
  assert.ok(checkBuiltCase('a-case', page({ canon: 'https://cxbyte.com/blog/a-case/' }), () => true).some((e) => /canonical/.test(e)));
  assert.ok(checkBuiltCase('a-case', page({ h2: '<h2>Problem</h2><h2>Result</h2><h2>Links</h2>' }), () => true).some((e) => /How it works/.test(e)));
  assert.ok(checkBuiltCase('a-case', page({ h2: '<h2>Problem</h2><h2>How it works</h2><img src="/x.svg"><h2>Approach</h2><h2>Result</h2><h2>Links</h2>' }), () => true).some((e) => /alt text/.test(e)));
  assert.ok(checkBuiltCase('a-case', page(), () => false).some((e) => /was not built/.test(e)));
});
