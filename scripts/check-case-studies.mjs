// Checks every case study (cxbyte/cxbyte.github.io#81), the template included.
// Source: the same rules as a post (scripts/check-posts.mjs: front matter, file name, alt text, link hygiene,
// personal data) plus the case-study structure: the body has the sections Problem, How it works, Approach and
// Result in this order, "How it works" holds a diagram (an image whose file exists), the front matter has links,
// and `project`, if set, names a project page. Built site: the canonical link, description, OG tags and OG image
// of every built case study, the section order on the page and the list page linking each one. A published case
// study must be built; a draft must not be, unless --preview (the CI build that includes drafts to check the template).
// Usage: node scripts/check-case-studies.mjs [dist] [--preview] [--dir src/content/case-studies]
import { existsSync } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkBuilt, frontMatter, lintProse } from './check-posts.mjs';

export const SECTIONS = ['Problem', 'How it works', 'Approach', 'Result'];
// The page adds these after the body; the body must not have its own.
const RESERVED = ['Stack', 'Links'];

// Level-2 headings of a Markdown body, outside fenced code: [{ text, start }].
export function headings(body) {
  const out = [];
  const re = /^## +(.+?)\s*#*\s*$/gm;
  const code = [...body.matchAll(/```[\s\S]*?```/g)].map((m) => [m.index, m.index + m[0].length]);
  for (const m of body.matchAll(re)) {
    if (code.some(([a, b]) => m.index > a && m.index < b)) continue;
    out.push({ text: m[1].trim(), start: m.index });
  }
  return out;
}

// Links in the front matter: lines like `  - { title: "...", url: /path/ }` under `links:`.
export function frontLinks(src) {
  const fm = src.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] ?? '';
  const block = fm.match(/^links:[ \t]*\r?\n((?:[ \t]+.*\r?\n?)*)/m)?.[1] ?? '';
  return [...block.matchAll(/url:\s*["']?([^"',}\s]+)/g)].map((m) => m[1]);
}

// lintCaseStudy returns { errors, warnings }. `exists(rel)` says whether a file next to the case study exists;
// `projects` is the list of project page ids.
export function lintCaseStudy(name, src, { exists = () => true, projects = [] } = {}) {
  const errors = [];
  const warnings = [];
  const slug = name.replace(/\.md$/, '');
  if (!name.endsWith('.md')) errors.push('a case study is a .md file');
  if (!slug.startsWith('_') && !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push('file name must be a lowercase kebab-case slug (it becomes the URL)');
  const fm = frontMatter(src);
  if (!fm) return { errors: [...errors, 'missing front matter'], warnings };
  const { fields: f, body } = fm;
  if (!f.title) errors.push('front matter: title is empty');
  if (!f.description) errors.push('front matter: description is empty');
  else if (f.description.length > 300) warnings.push(`description is ${f.description.length} characters; link previews and search results cut it near 160-300`);
  if (!f.pubDate || Number.isNaN(Date.parse(f.pubDate))) errors.push('front matter: pubDate is missing or not a date');
  if (f.updatedDate && Number.isNaN(Date.parse(f.updatedDate))) errors.push('front matter: updatedDate is not a date');
  if (!/^(true|false)$/.test(f.draft ?? '')) errors.push('front matter: set draft to true or false explicitly');
  if (f.project && !projects.includes(f.project)) errors.push(`front matter: project "${f.project}" is not a page in src/content/projects`);
  const links = frontLinks(src);
  if (links.length === 0) errors.push('front matter: add at least one entry under links (project page, post, public repo)');
  for (const u of links) {
    if (/^http:\/\//i.test(u)) errors.push(`front matter link ${u} uses http://; use https://`);
    else if (!u.startsWith('/') && !u.startsWith('https://')) errors.push(`front matter link ${u} must be a site path (/...) or an https:// URL`);
  }

  // Structure: the four sections, in order; nothing the page adds itself.
  const hs = headings(body);
  const names = hs.map((h) => h.text);
  if (/^# /m.test(body.replace(/```[\s\S]*?```/g, ''))) errors.push('the body must not have a level-1 heading: the page shows the title');
  let at = -1;
  for (const s of SECTIONS) {
    const i = names.indexOf(s);
    if (i === -1) errors.push(`missing section "## ${s}"`);
    else if (i < at) errors.push(`section "## ${s}" is out of order; the order is ${SECTIONS.join(', ')}`);
    else at = i;
  }
  for (const r of RESERVED) if (names.includes(r)) errors.push(`remove "## ${r}": the page adds it from the front matter`);
  if (new Set(names).size !== names.length) errors.push('a section heading is repeated');

  // The diagram: an image in "How it works" whose file exists.
  const hw = hs.findIndex((h) => h.text === 'How it works');
  if (hw !== -1) {
    const section = body.slice(hs[hw].start, hs[hw + 1]?.start ?? body.length);
    const images = [...section.matchAll(/!\[[^\]]*\]\(([^)\s]+)[^)]*\)/g)].map((m) => m[1]);
    if (images.length === 0) errors.push('"## How it works" needs a diagram: ![what it shows](./<slug>/diagram.svg)');
    for (const img of images) {
      if (img.startsWith('./') && !exists(img)) errors.push(`diagram ${img} does not exist next to the case study`);
    }
  }

  lintProse(f, body, errors, warnings);
  return { errors, warnings };
}

// checkBuiltCase looks at the built page of one case study.
export function checkBuiltCase(slug, html, hasFile) {
  const errors = checkBuilt(slug, html, hasFile, 'case-studies');
  const h2 = [...html.matchAll(/<h2[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim());
  let at = -1;
  for (const s of [...SECTIONS, 'Links']) {
    const i = h2.indexOf(s);
    if (i === -1 || i < at) {
      errors.push(`built page lacks the section "${s}" in its place (${SECTIONS.join(', ')}, Links)`);
      break;
    }
    at = i;
  }
  for (const m of html.matchAll(/<img\b[^>]*>/g)) {
    if (!/\salt="[^"]+"/.test(m[0])) errors.push(`built page has an image without alt text: ${m[0].slice(0, 80)}`);
  }
  if (!/<script type="application\/ld\+json">[^<]*"@type":"Article"/.test(html)) errors.push('built page has no Article JSON-LD');
  return errors;
}

async function main() {
  const args = process.argv.slice(2);
  const preview = args.includes('--preview');
  const dirArg = args.includes('--dir') ? args[args.indexOf('--dir') + 1] : undefined;
  const positional = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--dir');
  const dist = path.resolve(positional[0] ?? 'dist');
  const dir = path.resolve(dirArg ?? 'src/content/case-studies');
  const ci = process.env.GITHUB_ACTIONS === 'true';
  const projects = (await readdir(path.resolve('src/content/projects')).catch(() => []))
    .filter((n) => n.endsWith('.md'))
    .map((n) => n.replace(/\.md$/, ''));
  let failed = 0;
  let files = 0;
  let built = 0;
  const report = (kind, name, msg) => {
    console.log(ci ? `::${kind} file=${path.relative(process.cwd(), path.join(dir, name))}::${msg}` : `${kind} ${name}: ${msg}`);
  };
  const builtSlugs = [];
  for (const name of (await readdir(dir).catch(() => [])).sort()) {
    if (!name.endsWith('.md')) continue;
    files++;
    const src = await readFile(path.join(dir, name), 'utf8');
    const exists = (rel) => existsSync(path.join(dir, rel));
    const { errors, warnings } = lintCaseStudy(name, src, { exists, projects });
    const slug = name.replace(/\.md$/, '');
    const draft = frontMatter(src)?.fields.draft !== 'false';
    const page = path.join(dist, 'case-studies', slug, 'index.html');
    if (existsSync(page)) {
      built++;
      builtSlugs.push(slug);
      if (draft && !preview) errors.push(`draft was built into ${path.relative(process.cwd(), page)}; drafts belong only in the preview build`);
      errors.push(...checkBuiltCase(slug, await readFile(page, 'utf8'), (p) => existsSync(path.join(dist, p))));
    } else if (!draft || preview) {
      errors.push(`case-studies/${slug}/index.html was not built (run npm run build${preview ? ':preview' : ''} first)`);
    }
    for (const w of warnings) report('warning', name, w);
    for (const e of errors) { report('error', name, e); failed++; }
  }
  const index = path.join(dist, 'case-studies', 'index.html');
  if (builtSlugs.length > 0) {
    if (!existsSync(index)) { report('error', 'index', 'case-studies/index.html was not built'); failed++; }
    else {
      const html = await readFile(index, 'utf8');
      for (const s of builtSlugs) {
        if (!html.includes(`href="/case-studies/${s}/"`)) { report('error', 'index', `the list page does not link /case-studies/${s}/`); failed++; }
      }
    }
  } else if (existsSync(index)) { report('error', 'index', 'case-studies/index.html was built with no case study to list'); failed++; }
  if (preview && built === 0) { report('error', 'preview', 'the preview build has no case study: the template was not built'); failed++; }
  if (failed) {
    console.error(`\ncase studies check failed: ${failed} problem(s)`);
    process.exit(1);
  }
  console.log(`case studies ok: ${files} file(s) checked, ${built} built page(s)${preview ? ' (preview, drafts included)' : ''}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
