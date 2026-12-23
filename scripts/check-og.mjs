// Open Graph check for the built site (#73). For every page that can be shared (all pages in dist/ except the
// 404 page): og:image is an absolute URL on the site origin, points at a built PNG or JPEG of exactly 1200x630
// under the weight limit; og:image:width/height agree with the file; og:image:alt, twitter:card and twitter:image
// are present and not empty. For every published post and a fixture list of tricky titles: the title fits the image
// (no clipped or overflowing text, no characters the image font lacks). Case-study titles too (#81).
// Usage: node scripts/check-og.mjs [dist] [posts dir]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { titleProblems } from '../src/lib/og-layout.mjs';

export const ORIGIN = 'https://cxbyte.com';
export const MAX_BYTES = 200 * 1024; // chat apps cut off around 300 KB; stay well under
export const WIDTH = 1200;
export const HEIGHT = 630;

// Titles the image must survive (a long one, a long word, accents, punctuation).
export const TRICKY_TITLES = [
  'Why reading what agents write is the bottleneck, and what a small team can do about it before it slows everything down',
  'Internationalization, interoperability and counterrevolutionaries',
  'Café, naïve, résumé: “curly quotes” and — dashes – in a title',
  'MCP: a hub, a tunnel & <Access> — 100% read-only?',
];

// [width, height, kind] of a PNG or JPEG file, or null.
export function imageInfo(buf) {
  if (buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) {
    return { kind: 'png', width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8) {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const marker = buf[i + 1];
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { kind: 'jpeg', height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
      i += 2 + buf.readUInt16BE(i + 2);
    }
    return { kind: 'jpeg', width: 0, height: 0 };
  }
  return null;
}

const meta = (html, attr, name) => {
  const m = html.match(new RegExp(`<meta[^>]*?\\s${attr}="${name}"[^>]*?\\scontent="([^"]*)"`, 'i')) ?? html.match(new RegExp(`<meta[^>]*?\\scontent="([^"]*)"[^>]*?\\s${attr}="${name}"`, 'i'));
  return m ? m[1].trim() : null;
};

// Problems of one page. `read(sitePath)` gives the built file as a Buffer or null.
export function checkPage(html, read) {
  const errors = [];
  const og = meta(html, 'property', 'og:image');
  if (!og) return ['no og:image'];
  if (!og.startsWith(`${ORIGIN}/`)) return [`og:image ${og} is not an absolute URL on ${ORIGIN}`];
  const sitePath = decodeURI(og.slice(ORIGIN.length)).split(/[?#]/)[0];
  const file = read(sitePath);
  if (!file) return [`og:image file ${sitePath} was not built`];
  const info = imageInfo(file);
  if (!info) errors.push(`og:image ${sitePath} is neither PNG nor JPEG`);
  else {
    if (info.width !== WIDTH || info.height !== HEIGHT) errors.push(`og:image ${sitePath} is ${info.width}x${info.height}, not ${WIDTH}x${HEIGHT}`);
    for (const [name, want] of [['og:image:width', info.width], ['og:image:height', info.height]]) {
      const v = meta(html, 'property', name);
      if (v !== null && Number(v) !== want) errors.push(`${name} says ${v} but the file is ${want}`);
    }
  }
  if (file.length > MAX_BYTES) errors.push(`og:image ${sitePath} weighs ${Math.round(file.length / 1024)} KB, over the ${MAX_BYTES / 1024} KB limit`);
  if (!meta(html, 'property', 'og:image:alt')) errors.push('og:image:alt is missing or empty');
  if (!meta(html, 'name', 'twitter:card')) errors.push('twitter:card is missing or empty');
  if (!meta(html, 'name', 'twitter:image')) errors.push('twitter:image is missing or empty');
  return errors;
}

export const titleOf = (src) => {
  const fm = src.match(/^---\n([\s\S]*?)\n---/);
  const t = fm?.[1].match(/^title:\s*(.*)$/m)?.[1]?.trim();
  if (!t) return null;
  return t.replace(/^(["'])([\s\S]*)\1$/, '$2');
};
const isDraft = (src) => /^draft:\s*true\b/m.test(src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '');

async function walk(dir) {
  const out = [];
  for (const e of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...(await walk(full)));
    else if (e.name.endsWith('.html')) out.push(full);
  }
  return out;
}

async function main() {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const postsDir = path.resolve(process.argv[3] ?? 'src/content/blog');
  const ci = process.env.GITHUB_ACTIONS === 'true';
  const { readFileSync, existsSync, statSync } = await import('node:fs');
  const read = (p) => {
    const f = path.join(dist, p);
    return f.startsWith(dist) && existsSync(f) && statSync(f).isFile() ? readFileSync(f) : null;
  };
  let failed = 0;
  let pages = 0;
  const report = (file, msg) => {
    failed++;
    console.log(ci ? `::error file=${file}::${msg}` : `error ${file}: ${msg}`);
  };
  for (const page of (await walk(dist)).sort()) {
    const rel = path.relative(dist, page).split(path.sep).join('/');
    if (/^404(\/index)?\.html$/.test(rel)) continue;
    pages++;
    for (const e of checkPage(await readFile(page, 'utf8'), read)) report(`dist/${rel}`, e);
  }
  let titles = 0;
  for (const name of (await readdir(postsDir).catch(() => [])).sort()) {
    if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
    const src = await readFile(path.join(postsDir, name), 'utf8');
    const title = titleOf(src);
    if (!title || isDraft(src)) continue;
    titles++;
    for (const p of await titleProblems(title)) report(path.relative(process.cwd(), path.join(postsDir, name)), `OG image title: ${p}`);
  }
  // Case studies (#81): published ones, and any built into this dist (the preview build has the template).
  const caseDir = path.resolve('src/content/case-studies');
  for (const name of (await readdir(caseDir).catch(() => [])).sort()) {
    if (!name.endsWith('.md')) continue;
    const src = await readFile(path.join(caseDir, name), 'utf8');
    const title = titleOf(src);
    const built = existsSync(path.join(dist, 'case-studies', name.replace(/\.md$/, ''), 'index.html'));
    if (!title || (isDraft(src) && !built)) continue;
    titles++;
    for (const p of await titleProblems(title)) report(path.relative(process.cwd(), path.join(caseDir, name)), `OG image title: ${p}`);
  }
  if (failed) {
    console.error(`\nOG check failed: ${failed} problem(s)`);
    process.exit(1);
  }
  console.log(`og ok: ${pages} page(s), ${titles} title(s) of posts and case studies checked`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
