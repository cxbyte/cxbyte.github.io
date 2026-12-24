// Visual check, step 2 (cxbyte/cxbyte.github.io#88, epic #86): compare two folders of screenshots taken by
// scripts/check-visual.mjs (for example one from a master build and one from a PR build) pair by pair with
// pixelmatch. A page counts as changed when its size changed or more than maxDiffRatio of its pixels differ
// (a pixel differs when its colour distance is over pixelThreshold; anti-aliasing is ignored). A page found on
// one side only is reported (added or removed), never failed. Both values live in scripts/visual-pages.json.
import { readFile, readdir, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

export const DEFAULT_COMPARE = { maxDiffRatio: 0.001, pixelThreshold: 0.1 };
const PAD = [255, 0, 255, 255]; // magenta outside the smaller image, so a size change shows in the diff

export function validateCompare(c) {
  const errors = [];
  if (c === undefined) return errors;
  if (!(typeof c?.maxDiffRatio === 'number' && c.maxDiffRatio >= 0 && c.maxDiffRatio < 1)) errors.push('compare.maxDiffRatio must be a number from 0 to below 1');
  if (!(typeof c?.pixelThreshold === 'number' && c.pixelThreshold >= 0 && c.pixelThreshold <= 1)) errors.push('compare.pixelThreshold must be a number from 0 to 1');
  return errors;
}

function padTo(png, width, height) {
  if (png.width === width && png.height === height) return png.data;
  const out = Buffer.alloc(width * height * 4);
  for (let i = 0; i < out.length; i += 4) out.set(PAD, i);
  for (let y = 0; y < png.height; y++) png.data.copy(out, y * width * 4, y * png.width * 4, (y + 1) * png.width * 4);
  return out;
}

// Compare two PNG buffers. Returns { width, height, sizeA, sizeB, sizeChanged, diffPixels, ratio, changed, diff }
// where diff is a PNG buffer of the diff image (differing pixels in red over a faded copy of the base).
export function comparePngs(bufA, bufB, opts = DEFAULT_COMPARE) {
  const a = PNG.sync.read(bufA);
  const b = PNG.sync.read(bufB);
  const width = Math.max(a.width, b.width);
  const height = Math.max(a.height, b.height);
  const out = new PNG({ width, height });
  const diffPixels = pixelmatch(padTo(a, width, height), padTo(b, width, height), out.data, width, height, { threshold: opts.pixelThreshold });
  const sizeChanged = a.width !== b.width || a.height !== b.height;
  const ratio = diffPixels / (width * height);
  return {
    width,
    height,
    sizeA: `${a.width}x${a.height}`,
    sizeB: `${b.width}x${b.height}`,
    sizeChanged,
    diffPixels,
    ratio,
    changed: sizeChanged || ratio > opts.maxDiffRatio,
    diff: PNG.sync.write(out),
  };
}

// Compare every PNG of two screenshot folders. Each result: { file, status, ratio?, diffPixels?, sizeA?, sizeB? }
// with status same (no pixel differs), noise (some differ, within the threshold), changed, added (only in the
// head folder) or removed (only in the base folder). With diffDir, writes <name>.diff.png for noise and changed.
export async function compareDirs(baseDir, headDir, opts = DEFAULT_COMPARE, diffDir = null) {
  const pngs = async (d) => (await readdir(d)).filter((f) => f.endsWith('.png') && !f.endsWith('.diff.png')).sort();
  const [base, head] = await Promise.all([pngs(baseDir), pngs(headDir)]);
  const results = [];
  if (diffDir) await mkdir(diffDir, { recursive: true });
  for (const file of [...new Set([...base, ...head])].sort()) {
    if (!head.includes(file)) {
      results.push({ file, status: 'removed' });
      continue;
    }
    if (!base.includes(file)) {
      results.push({ file, status: 'added' });
      continue;
    }
    const [a, b] = await Promise.all([readFile(path.join(baseDir, file)), readFile(path.join(headDir, file))]);
    const r = a.equals(b) ? { diffPixels: 0, ratio: 0, changed: false, sizeChanged: false } : comparePngs(a, b, opts);
    const status = r.changed ? 'changed' : r.diffPixels > 0 ? 'noise' : 'same';
    results.push({ file, status, ratio: r.ratio, diffPixels: r.diffPixels, ...(r.sizeChanged ? { sizeA: r.sizeA, sizeB: r.sizeB } : {}) });
    if (diffDir && r.diff && status !== 'same') await writeFile(path.join(diffDir, file.replace(/\.png$/, '.diff.png')), r.diff);
  }
  return results;
}

export const failed = (results) => results.filter((r) => r.status === 'changed');

// One line per page that is not the same, for the console (and, later, the job summary of #89).
export function reportLines(results) {
  return results
    .filter((r) => r.status !== 'same')
    .map((r) => {
      if (r.status === 'added' || r.status === 'removed') return `${r.status.padEnd(7)} ${r.file} (on one side only, not a failure)`;
      const pct = `${(r.ratio * 100).toFixed(3)}% of pixels differ`;
      return `${r.status.padEnd(7)} ${r.file}: ${pct}${r.sizeA ? `, size ${r.sizeA} -> ${r.sizeB}` : ''}`;
    });
}

const pct = (r) => (typeof r.ratio === 'number' ? `${(r.ratio * 100).toFixed(3)}%` : '');
const LABEL = { changed: 'changed', noise: 'within threshold', added: 'added (PR only)', removed: 'removed (master only)' };

// Markdown for the job summary (#89): the counts, then one table row per page that is not identical.
export function summaryMarkdown(results, opts = DEFAULT_COMPARE, accepted = false) {
  const count = (s) => results.filter((r) => r.status === s).length;
  const bad = failed(results).length;
  const lines = [
    `### Visual check: ${bad ? `${bad} page${bad === 1 ? '' : 's'} changed` : 'no layout change'}`,
    '',
    `${count('same')} identical, ${count('noise')} within ${(opts.maxDiffRatio * 100).toFixed(2)}% of pixels, ${bad} changed, ${count('added')} added, ${count('removed')} removed.`,
  ];
  if (bad && accepted) lines.push('', 'Accepted by the label `visual-change`, so the job is green: the review reads the diffs before the merge.');
  const rows = results.filter((r) => r.status !== 'same');
  if (rows.length) {
    lines.push('', '| Screenshot | Result | Pixels that differ | Size |', '| --- | --- | --- | --- |');
    for (const r of rows) lines.push(`| \`${r.file}\` | ${LABEL[r.status]} | ${pct(r)} | ${r.sizeA ? `${r.sizeA} → ${r.sizeB}` : ''} |`);
  }
  return lines.join('\n') + '\n';
}

// A page next to the diff images showing master, PR and diff side by side for every page that is not identical.
// baseRel and headRel are the screenshot folders relative to the diff folder.
export function compareGalleryHtml(results, baseRel, headRel) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const img = (src, alt) => `<a href="${esc(src)}"><img src="${esc(src)}" alt="${esc(alt)}" loading="lazy"></a>`;
  const rows = results
    .filter((r) => r.status !== 'same')
    .map((r) => {
      const before = r.status === 'added' ? '<p>not on master</p>' : img(`${baseRel}/${r.file}`, `${r.file} on master`);
      const after = r.status === 'removed' ? '<p>not in the PR</p>' : img(`${headRel}/${r.file}`, `${r.file} in the PR`);
      const diff = r.status === 'changed' || r.status === 'noise' ? img(r.file.replace(/\.png$/, '.diff.png'), `${r.file} diff`) : '';
      return `<section><h2>${esc(r.file)}: ${esc(LABEL[r.status])} ${esc(pct(r))}</h2><div class="row"><figure><figcaption>master</figcaption>${before}</figure><figure><figcaption>PR</figcaption>${after}</figure><figure><figcaption>diff</figcaption>${diff}</figure></div></section>`;
    });
  return `<!doctype html><meta charset="utf-8"><title>cxbyte.com visual changes</title>
<style>body{font:14px system-ui,sans-serif;margin:16px}.row{display:flex;gap:16px;align-items:flex-start}figure{margin:0}img{width:320px;border:1px solid #ccc;display:block}h2{font-size:16px}</style>
<h1>cxbyte.com visual changes</h1>${rows.length ? rows.join('\n') : '<p>Every screenshot is identical.</p>'}\n`;
}
