// Link check for the built site (cxbyte/cxbyte.github.io#23).
// Reads every HTML page in dist/ and checks href, src, srcset and og/twitter image links
// (a page's own canonical URL is skipped: the 404 page names /404/, which is never linked).
// Internal links (relative, root-relative or on https://cxbyte.com) must point to a file in dist/,
// and a #fragment must match an id on the target page: a broken one fails the check.
// External links are fetched and only warn, so a flaky third-party site never blocks a PR.
// Usage: node scripts/check-links.mjs [dist] [--no-external]
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';

const args = process.argv.slice(2);
const distDir = path.resolve(args.find((a) => !a.startsWith('--')) ?? 'dist');
const checkExternal = !args.includes('--no-external');
const SITE_ORIGINS = ['https://cxbyte.com', 'http://cxbyte.com', 'https://www.cxbyte.com'];
const SKIP_SCHEMES = /^(mailto|tel|javascript|data|sms):/i;
const inCI = process.env.GITHUB_ACTIONS === 'true';

async function walk(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...(await walk(full)));
    else if (entry.name.endsWith('.html')) out.push(full);
  }
  return out;
}

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

// Links in one page. Text inside <pre>/<code> is entity-escaped, so example markup there does not match.
function extractLinks(html) {
  const links = [];
  const attr = /<([a-zA-Z][\w-]*)\b[^>]*?>/g;
  for (const [tag, name] of html.matchAll(attr)) {
    const get = (a) => {
      const m = tag.match(new RegExp(`\\s${a}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i'));
      return m ? decodeEntities(m[1] ?? m[2]) : null;
    };
    const lower = name.toLowerCase();
    for (const a of ['href', 'src']) {
      const v = get(a);
      // A page's own canonical URL and preconnect hints are not links a reader follows.
      if (v !== null && !(lower === 'link' && /canonical|preconnect|dns-prefetch/i.test(get('rel') ?? ''))) links.push(v);
    }
    const srcset = get('srcset');
    if (srcset) for (const part of srcset.split(',')) links.push(part.trim().split(/\s+/)[0]);
    if (lower === 'meta' && /^(og:image|twitter:image)$/i.test(get('property') ?? get('name') ?? '')) {
      const v = get('content');
      if (v) links.push(v);
    }
  }
  return links.map((l) => l.trim()).filter(Boolean);
}

function extractIds(html) {
  const ids = new Set();
  for (const m of html.matchAll(/\sid\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) ids.add(decodeEntities(m[1] ?? m[2]));
  // <a name="..."> is an old-style anchor; <meta name="..."> is not, so only <a> counts.
  for (const m of html.matchAll(/<a\b[^>]*?\sname\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) ids.add(decodeEntities(m[1] ?? m[2]));
  return ids;
}

async function exists(p) {
  try {
    return (await stat(p)).isFile();
  } catch {
    return false;
  }
}

// Maps a site path like /blog/x/ to the file in dist/ that serves it, or null.
async function resolveFile(sitePath) {
  let rel;
  try {
    rel = decodeURIComponent(sitePath);
  } catch {
    rel = sitePath;
  }
  const base = path.join(distDir, rel);
  if (!base.startsWith(distDir)) return null;
  const candidates = rel.endsWith('/') ? [path.join(base, 'index.html')] : [base, `${base}.html`, path.join(base, 'index.html')];
  for (const c of candidates) if (await exists(c)) return c;
  return null;
}

const pages = await walk(distDir);
const htmlCache = new Map();
async function idsOf(file) {
  if (!htmlCache.has(file)) htmlCache.set(file, extractIds(await readFile(file, 'utf8')));
  return htmlCache.get(file);
}

const broken = [];
const external = new Map(); // url -> first page that links it
let internalCount = 0;

for (const page of pages) {
  const html = await readFile(page, 'utf8');
  const rel = path.relative(distDir, page).split(path.sep).join('/');
  const pageUrl = new URL(rel.endsWith('index.html') ? rel.slice(0, -'index.html'.length) : rel, 'https://cxbyte.com/');
  for (const link of extractLinks(html)) {
    if (SKIP_SCHEMES.test(link)) continue;
    let url;
    try {
      url = new URL(link, pageUrl);
    } catch {
      broken.push({ page: rel, link, why: 'not a valid URL' });
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    if (!SITE_ORIGINS.includes(url.origin)) {
      const clean = url.href.split('#')[0];
      if (!external.has(clean)) external.set(clean, rel);
      continue;
    }
    internalCount++;
    const target = await resolveFile(url.pathname);
    if (!target) {
      broken.push({ page: rel, link, why: 'no such page or file in dist/' });
      continue;
    }
    const fragment = url.hash.slice(1);
    if (fragment && target.endsWith('.html')) {
      let id = fragment;
      try {
        id = decodeURIComponent(fragment);
      } catch {}
      if (!(await idsOf(target)).has(id)) broken.push({ page: rel, link, why: `no element with id "${id}" on the target page` });
    }
  }
}

async function checkUrl(url) {
  for (const method of ['HEAD', 'GET']) {
    try {
      const res = await fetch(url, {
        method,
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; cxbyte-link-check)' },
      });
      if (res.status < 400) return null;
      if (method === 'GET') return `HTTP ${res.status}`;
    } catch (err) {
      if (method === 'GET') return err.name === 'TimeoutError' ? 'timed out' : err.message;
    }
  }
  return null;
}

const warnings = [];
if (checkExternal) {
  const queue = [...external.keys()];
  await Promise.all(
    Array.from({ length: 8 }, async () => {
      while (queue.length) {
        const url = queue.shift();
        const problem = await checkUrl(url);
        if (problem) warnings.push({ page: external.get(url), link: url, why: problem });
      }
    }),
  );
}

for (const w of warnings) {
  console.log(inCI ? `::warning file=dist/${w.page}::External link ${w.link}: ${w.why}` : `warning: dist/${w.page}: ${w.link} (${w.why})`);
}
for (const b of broken) {
  console.log(inCI ? `::error file=dist/${b.page}::Broken link ${b.link}: ${b.why}` : `error: dist/${b.page}: ${b.link} (${b.why})`);
}
console.log(
  `Checked ${pages.length} pages: ${internalCount} internal links, ${broken.length} broken; ` +
    (checkExternal ? `${external.size} external links, ${warnings.length} warnings.` : `${external.size} external links not checked.`),
);
process.exit(broken.length ? 1 : 0);
