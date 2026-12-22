// Check for dist/llms.txt (cxbyte/cxbyte.github.io#50).
// The file must exist, follow the llms.txt shape (H1, blockquote summary, link sections), link to
// About, Projects and the CV, and list every published post (draft: false) under its real URL.
// Usage: node scripts/check-llms.mjs [dist]
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const dist = path.resolve(process.argv[2] ?? 'dist');
const origin = 'https://cxbyte.com';
const errors = [];

let text = '';
try {
  text = await readFile(path.join(dist, 'llms.txt'), 'utf8');
} catch {
  console.error(`llms.txt check failed: ${path.join(dist, 'llms.txt')} was not built`);
  process.exit(1);
}

if (!/^# \S/.test(text)) errors.push('first line must be an H1 with the site name');
if (!/^> \S/m.test(text)) errors.push('missing the blockquote summary');
for (const link of ['/about/', '/projects/', '/cv.pdf']) {
  if (!text.includes(`](${origin}${link})`)) errors.push(`missing link to ${link}`);
}

// Published posts: every *.md in src/content/blog except templates and drafts.
const dir = path.resolve('src/content/blog');
let published = 0;
for (const name of await readdir(dir)) {
  if (!/\.(md|mdx)$/.test(name) || name.startsWith('_')) continue;
  const src = await readFile(path.join(dir, name), 'utf8');
  const front = src.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? '';
  if (/^draft:\s*true\s*$/m.test(front)) {
    const slug = name.replace(/\.(md|mdx)$/, '');
    if (text.includes(`/blog/${slug}/`)) errors.push(`draft ${slug} must not be listed`);
    continue;
  }
  published++;
  const slug = name.replace(/\.(md|mdx)$/, '');
  if (!text.includes(`](${origin}/blog/${slug}/)`)) errors.push(`post ${slug} is not listed`);
  if (!text.includes(`](${origin}/blog/${slug}.md)`)) errors.push(`post ${slug} has no Markdown link`);
  // The Markdown version (#51): built next to the page, starts with the title, no front matter, linked from the page.
  try {
    const md = await readFile(path.join(dist, 'blog', `${slug}.md`), 'utf8');
    if (!/^# \S/.test(md)) errors.push(`blog/${slug}.md must start with an H1`);
    if (/^---\n/.test(md) || /^draft:|^pubDate:/m.test(md)) errors.push(`blog/${slug}.md still has front matter`);
  } catch {
    errors.push(`blog/${slug}.md was not built`);
  }
  try {
    const html = await readFile(path.join(dist, 'blog', slug, 'index.html'), 'utf8');
    if (!html.includes(`rel="alternate" type="text/markdown" href="/blog/${slug}.md"`)) errors.push(`blog/${slug}/ has no rel=alternate link to its Markdown`);
  } catch {
    errors.push(`blog/${slug}/index.html was not built`);
  }
}
if (published === 0) errors.push('no published posts found: the check cannot prove anything');

if (errors.length) {
  console.error('llms.txt check failed:\n- ' + errors.join('\n- '));
  process.exit(1);
}
console.log(`llms.txt ok: ${published} posts listed`);
