// Check the JSON-LD in dist (cxbyte/cxbyte.github.io#52).
// Every published post must embed an Article (headline, dates, author, canonical URL) and the Person it
// names; the home page and About must embed the Person. Blocks must be valid JSON.
// Usage: node scripts/check-jsonld.mjs [dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const origin = 'https://cxbyte.com';
const errors = [];

async function blocks(file) {
  let html;
  try {
    html = await readFile(file, 'utf8');
  } catch {
    errors.push(`${path.relative(dist, file)} was not built`);
    return [];
  }
  const out = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      out.push(JSON.parse(m[1]));
    } catch (e) {
      errors.push(`${path.relative(dist, file)}: JSON-LD is not valid JSON (${e.message})`);
    }
  }
  return out;
}

function checkPerson(where, list) {
  const p = list.find((b) => b['@type'] === 'Person');
  if (!p) return errors.push(`${where}: no Person block`);
  for (const k of ['@id', 'name', 'url', 'jobTitle', 'sameAs']) if (!p[k]) errors.push(`${where}: Person lacks ${k}`);
  if (p['@context'] !== 'https://schema.org') errors.push(`${where}: Person has the wrong @context`);
}

checkPerson('index.html', await blocks(path.join(dist, 'index.html')));
checkPerson('about/index.html', await blocks(path.join(dist, 'about', 'index.html')));

const dir = path.resolve('src/content/blog');
let posts = 0;
for (const name of await readdir(dir)) {
  if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
  const src = await readFile(path.join(dir, name), 'utf8');
  if (/^draft:\s*true\s*$/m.test(src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '')) continue;
  const slug = name.replace(/\.(md|mdx)$/, '');
  const where = `blog/${slug}/index.html`;
  const list = await blocks(path.join(dist, 'blog', slug, 'index.html'));
  posts++;
  const a = list.find((b) => b['@type'] === 'Article');
  if (!a) {
    errors.push(`${where}: no Article block`);
    continue;
  }
  for (const k of ['headline', 'datePublished', 'dateModified', 'author', 'url', 'image']) if (!a[k]) errors.push(`${where}: Article lacks ${k}`);
  if (a.url !== `${origin}/blog/${slug}/`) errors.push(`${where}: Article url is ${a.url}`);
  if (a.mainEntityOfPage?.['@id'] !== a.url) errors.push(`${where}: mainEntityOfPage must be the canonical URL`);
  for (const k of ['datePublished', 'dateModified']) if (Number.isNaN(Date.parse(a[k]))) errors.push(`${where}: ${k} is not a date`);
  if (a.author?.['@type'] !== 'Person' || !a.author?.name) errors.push(`${where}: author must be a Person with a name`);
  checkPerson(where, list);
  const p = list.find((b) => b['@type'] === 'Person');
  if (p && a.author?.['@id'] !== p['@id']) errors.push(`${where}: author does not point at the Person block`);
}
if (posts === 0) errors.push('no published posts found: the check cannot prove anything');

if (errors.length) {
  console.error('JSON-LD check failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(`JSON-LD ok: ${posts} posts with Article, Person on home and About`);
