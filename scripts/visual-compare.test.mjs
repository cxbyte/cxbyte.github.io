import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PNG } from 'pngjs';
import { DEFAULT_COMPARE, compareDirs, compareGalleryHtml, comparePngs, failed, reportLines, summaryMarkdown, validateCompare } from './visual-compare.mjs';

const script = fileURLToPath(new URL('./check-visual.mjs', import.meta.url));

// A white WxH PNG; paint(x, y) may return [r, g, b] to colour a pixel.
function png(width, height, paint = () => null) {
  const p = new PNG({ width, height });
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const [r, g, b] = paint(x, y) ?? [255, 255, 255];
      p.data[i] = r;
      p.data[i + 1] = g;
      p.data[i + 2] = b;
      p.data[i + 3] = 255;
    }
  }
  return PNG.sync.write(p);
}

const page = png(100, 100, (x, y) => (y >= 10 && y < 20 && x >= 10 && x < 90 ? [20, 20, 20] : null)); // a dark bar
const noisy = png(100, 100, (x, y) => (y >= 10 && y < 20 && x >= 10 && x < 90 ? [20, 20, 20] : x === 50 && y === 50 ? [0, 0, 0] : null)); // 1 pixel off: 0.01%
const moved = png(100, 100, (x, y) => (y >= 30 && y < 40 && x >= 10 && x < 90 ? [20, 20, 20] : null)); // the bar moved down
const taller = png(100, 120, (x, y) => (y >= 10 && y < 20 && x >= 10 && x < 90 ? [20, 20, 20] : null));

test('identical images: nothing differs', () => {
  const r = comparePngs(page, page);
  assert.equal(r.diffPixels, 0);
  assert.equal(r.changed, false);
});

test('small noise under the threshold is not a change', () => {
  const r = comparePngs(page, noisy, { maxDiffRatio: 0.001, pixelThreshold: 0.1 });
  assert.equal(r.diffPixels, 1);
  assert.equal(r.changed, false);
  assert.equal(comparePngs(page, noisy, { maxDiffRatio: 0, pixelThreshold: 0.1 }).changed, true, 'a zero threshold catches it');
});

test('a real layout change goes over the threshold and the diff marks it in red', () => {
  const r = comparePngs(page, moved);
  assert.equal(r.diffPixels, 1600);
  assert.equal(r.changed, true);
  const d = PNG.sync.read(r.diff);
  const i = (35 * 100 + 50) * 4;
  assert.deepEqual([...d.data.slice(i, i + 3)], [255, 0, 0]);
});

test('a page whose size changed is a change, even if the overlap matches', () => {
  const r = comparePngs(page, taller, { maxDiffRatio: 0.5, pixelThreshold: 0.1 });
  assert.equal(r.sizeChanged, true);
  assert.equal(r.changed, true);
  assert.equal(r.sizeA, '100x100');
  assert.equal(r.sizeB, '100x120');
  assert.equal(r.diffPixels, 100 * 20);
});

test('folders: same, noise, changed, added and removed; only changed fails; diffs are written', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'visual-cmp-'));
  const [base, head, diff] = ['base', 'head', 'diff'].map((d) => path.join(root, d));
  await mkdir(base);
  await mkdir(head);
  await writeFile(path.join(base, 'home-phone-light.png'), page);
  await writeFile(path.join(head, 'home-phone-light.png'), page);
  await writeFile(path.join(base, 'blog-phone-light.png'), page);
  await writeFile(path.join(head, 'blog-phone-light.png'), noisy);
  await writeFile(path.join(base, 'post-phone-light.png'), page);
  await writeFile(path.join(head, 'post-phone-light.png'), moved);
  await writeFile(path.join(base, 'about-phone-light.png'), page);
  await writeFile(path.join(head, 'cv-phone-light.png'), page);
  await writeFile(path.join(head, 'index.html'), 'gallery');
  const results = await compareDirs(base, head, DEFAULT_COMPARE, diff);
  assert.deepEqual(
    results.map((r) => [r.file, r.status]),
    [
      ['about-phone-light.png', 'removed'],
      ['blog-phone-light.png', 'noise'],
      ['cv-phone-light.png', 'added'],
      ['home-phone-light.png', 'same'],
      ['post-phone-light.png', 'changed'],
    ],
  );
  assert.deepEqual(failed(results).map((r) => r.file), ['post-phone-light.png']);
  assert.deepEqual((await readdir(diff)).sort(), ['blog-phone-light.diff.png', 'post-phone-light.diff.png']);
  const lines = reportLines(results);
  assert.equal(lines.length, 4);
  assert.match(lines.find((l) => l.includes('about')), /removed .*not a failure/);
  assert.match(lines.find((l) => l.includes('post')), /changed post-phone-light\.png: 16\.000% of pixels differ/);
});

test('a missing page alone does not fail', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'visual-cmp-'));
  const [base, head] = ['base', 'head'].map((d) => path.join(root, d));
  await mkdir(base);
  await mkdir(head);
  await writeFile(path.join(base, 'home-phone-light.png'), page);
  await writeFile(path.join(head, 'home-phone-light.png'), page);
  await writeFile(path.join(head, 'new-phone-light.png'), page);
  assert.deepEqual(failed(await compareDirs(base, head)), []);
});

test('compare settings are validated', () => {
  assert.deepEqual(validateCompare(undefined), []);
  assert.deepEqual(validateCompare(DEFAULT_COMPARE), []);
  assert.match(validateCompare({ maxDiffRatio: 1, pixelThreshold: 0.1 }).join(), /maxDiffRatio/);
  assert.match(validateCompare({ maxDiffRatio: 0.001, pixelThreshold: 2 }).join(), /pixelThreshold/);
});

const sample = [
  { file: 'home-phone-light.png', status: 'same', ratio: 0, diffPixels: 0 },
  { file: 'blog-phone-light.png', status: 'noise', ratio: 0.0001, diffPixels: 1 },
  { file: 'post-phone-light.png', status: 'changed', ratio: 0.16, diffPixels: 1600, sizeA: '390x900', sizeB: '390x950' },
  { file: 'cv-phone-light.png', status: 'added' },
  { file: 'about-phone-light.png', status: 'removed' },
];

test('job summary: a headline, the counts and one row per page that is not identical', () => {
  const md = summaryMarkdown(sample);
  assert.match(md, /^### Visual check: 1 page changed\n/);
  assert.match(md, /1 identical, 1 within 0\.10% of pixels, 1 changed, 1 added, 1 removed\./);
  assert.match(md, /\| `post-phone-light\.png` \| changed \| 16\.000% \| 390x900 → 390x950 \|/);
  assert.match(md, /\| `cv-phone-light\.png` \| added \(PR only\) \|/);
  assert.match(md, /\| `about-phone-light\.png` \| removed \(master only\) \|/);
  assert.doesNotMatch(md, /home-phone-light/);
  assert.equal(summaryMarkdown([sample[0]]), '### Visual check: no layout change\n\n1 identical, 0 within 0.10% of pixels, 0 changed, 0 added, 0 removed.\n');
});

test('summary says when the label accepted the change, and only then', () => {
  assert.match(summaryMarkdown(sample, DEFAULT_COMPARE, true), /1 page changed[\s\S]*Accepted by the label `visual-change`/);
  assert.doesNotMatch(summaryMarkdown(sample), /Accepted/);
  assert.doesNotMatch(summaryMarkdown([sample[0]], DEFAULT_COMPARE, true), /Accepted/);
});

test('command: a changed page exits 1, with --accept-changes 0, and both write the diff', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'visual-accept-'));
  try {
    for (const d of ['before', 'after']) await mkdir(path.join(dir, d));
    await writeFile(path.join(dir, 'before', 'home.png'), png(20, 20));
    await writeFile(path.join(dir, 'after', 'home.png'), png(20, 30));
    const run = (...extra) => {
      const r = spawnSync(process.execPath, [script, '--compare', path.join(dir, 'before'), path.join(dir, 'after'), '--diff', path.join(dir, 'diff'), ...extra],
        { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: 'true' } });
      return [r.status, r.stdout + r.stderr];
    };
    const [red, redOut] = run();
    assert.equal(red, 1, redOut);
    assert.match(redOut, /::error::Visual change: home\.png/);
    await rm(path.join(dir, 'diff'), { recursive: true });
    const [green, greenOut] = run('--accept-changes');
    assert.equal(green, 0, greenOut);
    assert.match(greenOut, /::warning::Visual change, accepted by the label: home\.png/);
    assert.ok((await readdir(path.join(dir, 'diff'))).includes('home.diff.png'));
    assert.equal(run('--accept-changes', 'extra')[0], 2);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('compare gallery: master, PR and diff side by side, nothing for identical pages', () => {
  const html = compareGalleryHtml(sample, '../before', '../after');
  assert.match(html, /src="\.\.\/before\/post-phone-light\.png"/);
  assert.match(html, /src="\.\.\/after\/post-phone-light\.png"/);
  assert.match(html, /src="post-phone-light\.diff\.png"/);
  assert.match(html, /cv-phone-light\.png: added \(PR only\)[\s\S]*not on master/);
  assert.match(html, /about-phone-light\.png: removed \(master only\)[\s\S]*not in the PR/);
  assert.doesNotMatch(html, /home-phone-light/);
  assert.match(compareGalleryHtml([sample[0]], 'a', 'b'), /Every screenshot is identical/);
});
