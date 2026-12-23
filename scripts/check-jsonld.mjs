// Check the JSON-LD in dist (cxbyte/cxbyte.github.io#52, #74). Offline only, no external validator.
// Every published post and every built case study (#81) must embed an Article and the Person it names; the home page and About must embed the
// Person. Beyond presence the rules are (README, "JSON-LD checks"):
//  - every block is valid JSON with @context https://schema.org; no page repeats a block or a @type;
//  - Person: @id, name, url, jobTitle, sameAs (a list of absolute https URLs, no repeats); @id and url on the site
//    origin; the Person block is identical on every page;
//  - Article: headline, description, datePublished, dateModified, author, url, image, inLanguage; the dates are
//    ISO 8601 with a time zone and dateModified is not before datePublished; url is the page's canonical URL;
//    mainEntityOfPage points at it; image is on the site origin; author is the Person of the site (same @id,
//    name and url); a publisher, if present, is the same on every post;
//  - a page that should not carry an Article does not.
// Usage: node scripts/check-jsonld.mjs [dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

export const ORIGIN = 'https://cxbyte.com';
export const PERSON_ID = `${ORIGIN}/#person`;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/;

const isUrl = (v) => {
  try {
    return new URL(v).protocol === 'https:';
  } catch {
    return false;
  }
};
const onSite = (v) => isUrl(v) && new URL(v).origin === ORIGIN;
const text = (v) => typeof v === 'string' && v.trim() !== '';
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Blocks of one page: [{ blocks, errors }]. `html` is the page source.
export function parseBlocks(html, where) {
  const blocks = [];
  const errors = [];
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    try {
      blocks.push(JSON.parse(m[1]));
    } catch (e) {
      errors.push(`${where}: JSON-LD is not valid JSON (${e.message})`);
    }
  }
  return { blocks, errors };
}

// Rules every page's blocks must meet.
export function checkBlocks(where, list) {
  const errors = [];
  const seen = new Set();
  for (const b of list) {
    if (b['@context'] !== 'https://schema.org') errors.push(`${where}: ${b['@type'] ?? 'a block'} has the wrong @context`);
    if (seen.has(b['@type'])) errors.push(`${where}: more than one ${b['@type']} block`);
    seen.add(b['@type']);
  }
  return errors;
}

export function checkPerson(where, p) {
  const errors = [];
  for (const k of ['@id', 'name', 'url', 'jobTitle']) if (!text(p[k])) errors.push(`${where}: Person lacks ${k}`);
  if (text(p['@id']) && p['@id'] !== PERSON_ID) errors.push(`${where}: Person @id is ${p['@id']}, not ${PERSON_ID}`);
  if (text(p.url) && !onSite(p.url)) errors.push(`${where}: Person url ${p.url} is not on ${ORIGIN}`);
  if (!Array.isArray(p.sameAs) || p.sameAs.length === 0) errors.push(`${where}: Person lacks sameAs`);
  else {
    for (const u of p.sameAs) if (!isUrl(u)) errors.push(`${where}: Person sameAs ${JSON.stringify(u)} is not an absolute https URL`);
    if (new Set(p.sameAs).size !== p.sameAs.length) errors.push(`${where}: Person sameAs repeats a URL`);
  }
  return errors;
}

export function checkArticle(where, a, slug, person, section = 'blog') {
  const errors = [];
  for (const k of ['headline', 'description', 'datePublished', 'dateModified', 'url', 'image', 'inLanguage']) if (!text(a[k])) errors.push(`${where}: Article lacks ${k}`);
  for (const k of ['datePublished', 'dateModified']) {
    if (text(a[k]) && (!ISO.test(a[k]) || Number.isNaN(Date.parse(a[k])))) errors.push(`${where}: ${k} ${JSON.stringify(a[k])} is not an ISO 8601 date and time with a zone`);
  }
  if (ISO.test(a.datePublished ?? '') && ISO.test(a.dateModified ?? '') && Date.parse(a.dateModified) < Date.parse(a.datePublished)) {
    errors.push(`${where}: dateModified is before datePublished`);
  }
  if (a.url !== `${ORIGIN}/${section}/${slug}/`) errors.push(`${where}: Article url is ${a.url}`);
  if (a.mainEntityOfPage?.['@id'] !== a.url) errors.push(`${where}: mainEntityOfPage must be the canonical URL`);
  if (text(a.image) && !onSite(a.image)) errors.push(`${where}: Article image ${a.image} is not on ${ORIGIN}`);
  const au = a.author;
  if (au?.['@type'] !== 'Person' || !text(au?.name)) errors.push(`${where}: author must be a Person with a name`);
  else if (person && (au['@id'] !== person['@id'] || au.name !== person.name || au.url !== person.url)) {
    errors.push(`${where}: author differs from the site's Person (@id, name and url must match)`);
  }
  if (a.publisher !== undefined && !(text(a.publisher?.name) && a.publisher?.['@type'])) errors.push(`${where}: publisher needs a @type and a name`);
  return errors;
}

// Rules across pages: the Person block is the same everywhere, the publisher is the same on every post.
export function checkConsistency(persons, publishers) {
  const errors = [];
  const [first, ...rest] = persons;
  for (const p of rest) if (!same(p.person, first.person)) errors.push(`${p.where}: Person differs from the one on ${first.where}`);
  const [pf, ...pr] = publishers;
  for (const p of pr) if (!same(p.publisher, pf.publisher)) errors.push(`${p.where}: publisher differs from the one on ${pf.where}`);
  return errors;
}

async function main() {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const errors = [];
  const persons = [];
  const publishers = [];
  const load = async (rel) => {
    let html;
    try {
      html = await readFile(path.join(dist, rel), 'utf8');
    } catch {
      errors.push(`${rel} was not built`);
      return [];
    }
    const { blocks, errors: e } = parseBlocks(html, rel);
    errors.push(...e, ...checkBlocks(rel, blocks));
    return blocks;
  };
  const personOf = (where, list) => {
    const p = list.find((b) => b['@type'] === 'Person');
    if (!p) {
      errors.push(`${where}: no Person block`);
      return null;
    }
    errors.push(...checkPerson(where, p));
    persons.push({ where, person: p });
    return p;
  };
  for (const rel of ['index.html', 'about/index.html']) {
    const list = await load(rel);
    personOf(rel, list);
    if (list.some((b) => b['@type'] === 'Article')) errors.push(`${rel}: an Article block does not belong on this page`);
  }
  const dir = path.resolve('src/content/blog');
  let posts = 0;
  for (const name of await readdir(dir)) {
    if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
    const src = await readFile(path.join(dir, name), 'utf8');
    if (/^draft:\s*true\s*$/m.test(src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '')) continue;
    const slug = name.replace(/\.(md|mdx)$/, '');
    const where = `blog/${slug}/index.html`;
    const list = await load(where);
    posts++;
    const a = list.find((b) => b['@type'] === 'Article');
    if (!a) {
      errors.push(`${where}: no Article block`);
      continue;
    }
    const p = personOf(where, list);
    errors.push(...checkArticle(where, a, slug, p));
    if (a.publisher !== undefined) publishers.push({ where, publisher: a.publisher });
  }
  if (posts === 0) errors.push('no published posts found: the check cannot prove anything');
  // Case studies (#81): a published one must be built; every built one (drafts too, in the preview build) is checked.
  const caseDir = path.resolve('src/content/case-studies');
  let cases = 0;
  const { existsSync } = await import('node:fs');
  for (const name of await readdir(caseDir).catch(() => [])) {
    if (!name.endsWith('.md')) continue;
    const src = await readFile(path.join(caseDir, name), 'utf8');
    const draft = !/^draft:\s*false\s*$/m.test(src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '');
    const slug = name.replace(/\.md$/, '');
    const where = `case-studies/${slug}/index.html`;
    if (draft && !existsSync(path.join(dist, where))) continue;
    const list = await load(where);
    cases++;
    const a = list.find((b) => b['@type'] === 'Article');
    if (!a) {
      errors.push(`${where}: no Article block`);
      continue;
    }
    const p = personOf(where, list);
    errors.push(...checkArticle(where, a, slug, p, 'case-studies'));
    if (a.publisher !== undefined) publishers.push({ where, publisher: a.publisher });
  }
  errors.push(...checkConsistency(persons, publishers));
  if (errors.length) {
    console.error('JSON-LD check failed:\n- ' + errors.join('\n- '));
    process.exit(1);
  }
  console.log(`JSON-LD ok: ${posts} posts and ${cases} case studies with Article, Person on home and About`);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
