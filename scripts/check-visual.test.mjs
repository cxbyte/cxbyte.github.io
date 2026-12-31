import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { compareExact, galleryHtml, shotList, validateConfig } from './check-visual.mjs';

const config = JSON.parse(await readFile(new URL('./visual-pages.json', import.meta.url), 'utf8'));

test('the committed page list is valid and covers the pages of #87 and the tools of mcp-hub', () => {
  assert.deepEqual(validateConfig(config), []);
  assert.deepEqual(config.pages.map((p) => p.path).filter((p) => !p.startsWith('/blog/') || p === '/blog/'), ['/', '/blog/', '/projects/', '/projects/mcp-hub/tools/', '/about/']);
  assert.equal(config.pages.filter((p) => /^\/blog\/[^/]+\/$/.test(p.path)).length, 1, 'one fixed post');
  assert.deepEqual(config.viewports.map((v) => v.width), [390, 1280]);
  assert.deepEqual(config.colorSchemes, ['light', 'dark']);
  assert.deepEqual(config.compare, { maxDiffRatio: 0.001, pixelThreshold: 0.1 });
});

test('every page in the list is a published page of the site', async () => {
  for (const p of config.pages.filter((p) => p.path.startsWith('/blog/') && p.path !== '/blog/')) {
    const slug = p.path.split('/')[2];
    const md = await readFile(new URL(`../src/content/blog/${slug}.md`, import.meta.url), 'utf8');
    assert.match(md, /^draft:\s*false\s*$/m, `${slug} must be published`);
  }
});

test('shot list: one file per page, width and scheme, unique names', () => {
  const shots = shotList(config);
  assert.equal(shots.length, config.pages.length * config.viewports.length * config.colorSchemes.length);
  assert.equal(new Set(shots.map((s) => s.file)).size, shots.length);
  assert.ok(shots.some((s) => s.file === 'home-phone-dark.png' && s.path === '/' && s.viewport.width === 390));
  assert.ok(shots.some((s) => s.file === 'about-desktop-light.png' && s.viewport.width === 1280));
  assert.deepEqual(shotList(config).map((s) => s.file), shots.map((s) => s.file), 'same order every time');
});

test('bad configs are refused with a reason', () => {
  const ok = structuredClone(config);
  const bad = (f) => { const c = structuredClone(ok); f(c); return validateConfig(c); };
  assert.match(bad((c) => { c.pages = []; }).join(), /pages must be a non-empty list/);
  assert.match(bad((c) => { c.pages[0].path = 'https://example.com/'; }).join(), /site path/);
  assert.match(bad((c) => { c.pages[0].path = '//example.com/'; }).join(), /site path/);
  assert.match(bad((c) => { c.pages[1].name = 'home'; }).join(), /duplicate page names: home/);
  assert.match(bad((c) => { c.pages[0].name = 'Home Page'; }).join(), /kebab-case/);
  assert.match(bad((c) => { c.viewports[0].width = 100; }).join(), /200 to 4000/);
  assert.match(bad((c) => { c.colorSchemes = ['light', 'sepia']; }).join(), /colorSchemes/);
  assert.match(bad((c) => { c.colorSchemes = ['dark', 'dark']; }).join(), /colorSchemes/);
  assert.match(bad((c) => { c.compare = { maxDiffRatio: 0.5, pixelThreshold: -1 }; }).join(), /pixelThreshold/);
  assert.deepEqual(bad((c) => { delete c.compare; }), [], 'compare is optional (defaults apply)');
  assert.equal(validateConfig(null).length, 3);
});

test('compareExact: same bytes, a changed byte, and files on one side only', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'visual-'));
  const a = path.join(root, 'a');
  const b = path.join(root, 'b');
  await mkdir(a);
  await mkdir(b);
  await writeFile(path.join(a, 'home-phone-light.png'), Buffer.from([1, 2, 3]));
  await writeFile(path.join(b, 'home-phone-light.png'), Buffer.from([1, 2, 3]));
  await writeFile(path.join(a, 'blog-phone-light.png'), Buffer.from([1, 2, 3]));
  await writeFile(path.join(b, 'blog-phone-light.png'), Buffer.from([1, 2, 4]));
  await writeFile(path.join(a, 'post-phone-light.png'), 'x');
  await writeFile(path.join(b, 'about-phone-light.png'), 'x');
  await writeFile(path.join(b, 'index.html'), 'not a screenshot');
  const r = await compareExact(a, b);
  assert.deepEqual(r, { same: ['home-phone-light.png'], differ: ['blog-phone-light.png'], onlyA: ['post-phone-light.png'], onlyB: ['about-phone-light.png'] });
});

test('gallery lists every shot and escapes text', () => {
  const html = galleryHtml([{ path: '/a?<b>', viewport: { name: 'phone', width: 390 }, scheme: 'dark', file: 'a-phone-dark.png' }]);
  assert.match(html, /src="a-phone-dark\.png"/);
  assert.match(html, /\/a\?&lt;b&gt;/);
  assert.doesNotMatch(html, /<b>/);
});
