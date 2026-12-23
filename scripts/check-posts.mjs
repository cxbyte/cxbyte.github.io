// Checks every post before it can be published (cxbyte/cxbyte.github.io#41).
// Source: front matter (title, description, date, tags, draft), file name, image alt text, link hygiene,
// and patterns of personal data (email addresses, phone numbers, home-directory paths, private network
// addresses). Built site: the canonical link, the description and OG tags, and the OG image file of every
// published post. Errors fail the check; warnings are only printed (as GitHub annotations in CI).
// What a script cannot judge (does the preview read well, do the links say what the text says) is the
// manual part of the PR checklist (.github/PULL_REQUEST_TEMPLATE/article.md).
// Usage: node scripts/check-posts.mjs [dist] [postsDir]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const origin = 'https://cxbyte.com';

export const PERSONAL = [
  [/[A-Za-z0-9._%+-]+@(?!example\.(?:com|org|net)\b)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/, 'an email address'],
  [/(?<![\w.])\+\d{1,3}[\s.-]?\(?\d{2,4}\)?[\s.-]?\d{3}[\s.-]?\d{2,4}\b/, 'a phone number'],
  [/(?:\/Users\/|\/home\/|C:\\Users\\)[A-Za-z0-9._-]+/, 'a home-directory path'],
  [/\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b/, 'a private network address'],
  [/\b[\w-]+\.ts\.net\b/, 'a Tailscale hostname'],
];

// Front matter as plain text: the repo has no YAML parser at the top level, and the fields are simple.
export function frontMatter(src) {
  const m = src.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const fields = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([A-Za-z]+):\s*(.*?)\s*$/);
    if (!kv) continue;
    let v = kv[2].replace(/\s+#.*$/, ''); // a trailing comment
    if (/^(["']).*\1$/.test(v)) v = v.slice(1, -1);
    fields[kv[1]] = v;
  }
  return { fields, body: m[2] };
}

// lintPost returns { errors, warnings } for one post file.
export function lintPost(name, src) {
  const errors = [];
  const warnings = [];
  const slug = name.replace(/\.(md|mdx)$/, '');
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) errors.push('file name must be a lowercase kebab-case slug (it becomes the URL)');
  const fm = frontMatter(src);
  if (!fm) return { errors: [...errors, 'missing front matter'], warnings };
  const { fields: f, body } = fm;
  if (!f.title) errors.push('front matter: title is empty');
  if (!f.description) errors.push('front matter: description is empty');
  else if (f.description.length > 300) warnings.push(`description is ${f.description.length} characters; link previews and search results cut it near 160-300`);
  if (!f.pubDate || Number.isNaN(Date.parse(f.pubDate))) errors.push('front matter: pubDate is missing or not a date');
  if (f.updatedDate && Number.isNaN(Date.parse(f.updatedDate))) errors.push('front matter: updatedDate is not a date');
  if (!/^\[.*\]$/.test(f.tags ?? '')) errors.push('front matter: tags must be a list like [go, mcp]');
  else {
    const tags = f.tags.slice(1, -1).split(',').map((t) => t.trim().replace(/^["']|["']$/g, '')).filter(Boolean);
    if (tags.length === 0) errors.push('front matter: add at least one tag');
    for (const t of tags) if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(t)) errors.push(`tag "${t}" must be lowercase kebab-case`);
    if (new Set(tags).size !== tags.length) errors.push('front matter: a tag is listed twice');
  }
  if (!/^(true|false)$/.test(f.draft ?? '')) errors.push('front matter: set draft to true or false explicitly');

  lintProse(f, body, errors, warnings);
  return { errors, warnings };
}

// lintProse adds the body rules (image alt text, link hygiene, personal data) to errors and warnings.
// Shared with scripts/check-case-studies.mjs.
export function lintProse(f, body, errors, warnings) {
  // Links and images outside fenced code.
  const prose = body.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  for (const m of prose.matchAll(/!\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g)) {
    if (!m[1].trim()) errors.push(`image ${m[2] || '(no URL)'} has no alt text`);
  }
  for (const m of prose.matchAll(/(?<!!)\[([^\]]*)\]\(([^)\s]*)[^)]*\)/g)) {
    const [, text, url] = m;
    if (!url) errors.push(`link "${text}" has an empty URL`);
    else if (/^http:\/\//i.test(url)) errors.push(`link ${url} uses http://; use https://`);
    else if (/^https?:\/\/(localhost|127\.|0\.0\.0\.0)/i.test(url)) errors.push(`link ${url} points at the local machine`);
    if (/^(here|link|this|click here|read more)$/i.test(text.trim())) warnings.push(`link text "${text}" says nothing about where it leads`);
  }
  // Personal data: everything but the title and description is the post text, code blocks included.
  const all = `${f.title ?? ''}\n${f.description ?? ''}\n${body}`;
  for (const [re, what] of PERSONAL) {
    const hit = all.match(re);
    if (hit) errors.push(`looks like ${what}: "${hit[0]}". Remove it, or write an example value (user@example.com)`);
  }
}

// checkBuilt looks at the built page of one published post (or, with section, of a case study).
export function checkBuilt(slug, html, hasFile, section = 'blog') {
  const errors = [];
  const want = `${origin}/${section}/${slug}/`;
  if (!html.includes(`<link rel="canonical" href="${want}">`)) errors.push(`built page lacks <link rel="canonical" href="${want}">`);
  if (!/<meta name="description" content="[^"]+"/.test(html)) errors.push('built page has no meta description');
  if (!/<meta property="og:title" content="[^"]+"/.test(html)) errors.push('built page has no og:title');
  const og = html.match(/<meta property="og:image" content="([^"]+)"/)?.[1];
  if (!og) errors.push('built page has no og:image');
  else if (!og.startsWith(`${origin}/`)) errors.push(`og:image ${og} is not on ${origin}`);
  else if (!hasFile(og.slice(origin.length))) errors.push(`og:image file ${og.slice(origin.length)} was not built`);
  return errors;
}

async function main() {
  const dist = path.resolve(process.argv[2] ?? 'dist');
  const dir = path.resolve(process.argv[3] ?? 'src/content/blog');
  const ci = process.env.GITHUB_ACTIONS === 'true';
  let failed = 0;
  let posts = 0;
  const report = (kind, name, msg) => {
    console.log(ci ? `::${kind} file=${path.relative(process.cwd(), path.join(dir, name))}::${msg}` : `${kind} ${name}: ${msg}`);
  };
  const { existsSync } = await import('node:fs');
  for (const name of (await readdir(dir)).sort()) {
    if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
    posts++;
    const src = await readFile(path.join(dir, name), 'utf8');
    const { errors, warnings } = lintPost(name, src);
    const fm = frontMatter(src);
    if (fm && fm.fields.draft === 'false') {
      const slug = name.replace(/\.(md|mdx)$/, '');
      let html = '';
      try {
        html = await readFile(path.join(dist, 'blog', slug, 'index.html'), 'utf8');
        errors.push(...checkBuilt(slug, html, (p) => existsSync(path.join(dist, p))));
      } catch {
        errors.push(`blog/${slug}/index.html was not built (run npm run build first)`);
      }
    }
    for (const w of warnings) report('warning', name, w);
    for (const e of errors) { report('error', name, e); failed++; }
  }
  if (failed) {
    console.error(`\nposts check failed: ${failed} problem(s)`);
    process.exit(1);
  }
  console.log(`posts ok: ${posts} post(s) checked`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
