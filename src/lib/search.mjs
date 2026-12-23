// Site search over posts (cxbyte/cxbyte.github.io#48). Pure functions shared by the build and the browser:
// - at build time src/pages/search-index.json.ts turns every published post into a plain-text entry;
// - in the browser src/pages/search.astro loads /search-index.json once and ranks entries with searchEntries().
// No server, no cookies, no storage, no external service. Plain JS so node --test can import it directly.

// Markdown body -> readable plain text (code blocks keep their text, link targets and markup are dropped).
export function plainText(md) {
  return String(md ?? '')
    .normalize('NFC')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/^(```|~~~)[^\n]*$/gm, ' ') // fence lines; the code inside stays searchable
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1') // images -> alt text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links -> link text
    .replace(/\[([^\]]+)\]\[[^\]]*\]/g, '$1') // reference links
    .replace(/^\s*\[[^\]]+\]:\s*\S+.*$/gm, ' ') // reference definitions
    .replace(/<[^>]+>/g, ' ') // inline HTML tags
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // headings
    .replace(/^\s{0,3}>\s?/gm, '') // blockquotes
    .replace(/^\s*(?:[-*+]|\d+\.)\s+(?:\[[ xX]\]\s+)?/gm, '') // list markers and task boxes
    .replace(/^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/gm, ' ') // table separator rows
    .replace(/\|/g, ' ')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])[*_]([^*_\n]+)[*_](?=[^\w*]|$)/g, '$1$2')
    .replace(/`+/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

// Post dates the way the blog list shows them (src/lib/dates.ts): in Pacific time, where the author lives;
// a pubDate without a time (YAML makes it midnight UTC) is a calendar date and stays as written.
const SITE_TZ = 'America/Los_Angeles';
const hasTime = (d) =>
  d.getUTCHours() !== 0 || d.getUTCMinutes() !== 0 || d.getUTCSeconds() !== 0 || d.getUTCMilliseconds() !== 0;
const tzOf = (d) => (hasTime(d) ? SITE_TZ : 'UTC');

// -> { date: '2026-12-19' (for sorting), dateLabel: 'Dec 19, 2026' (for display) }
export function postDate(value) {
  const d = value instanceof Date ? value : new Date(String(value ?? ''));
  if (Number.isNaN(d.valueOf())) return { date: '', dateLabel: '' };
  const timeZone = tzOf(d);
  return {
    date: d.toLocaleDateString('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone }),
    dateLabel: d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone }),
  };
}

// One index entry per post. `post` is { id, title, description, pubDate (Date|string), tags, body }.
export function indexEntry(post) {
  const { date, dateLabel } = postDate(post.pubDate);
  return {
    url: `/blog/${post.id}/`,
    title: String(post.title ?? ''),
    description: String(post.description ?? ''),
    date,
    dateLabel,
    tags: [...(post.tags ?? [])],
    text: plainText(post.body),
  };
}

// Case- and accent-insensitive form used for matching. Length is kept the same as the input wherever the
// input is NFC text, so an index in the folded string is the same index in the original (for snippets).
export function fold(s) {
  return String(s ?? '')
    .normalize('NFC')
    .replace(/./gsu, (ch) => {
      const base = ch.toLowerCase().normalize('NFD').replace(/\p{M}+/gu, '');
      return base.length === ch.length ? base : ch;
    });
}

// Query -> distinct search terms (letters and digits; one-letter terms dropped unless it is the whole query).
export function terms(query) {
  const all = fold(query).split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const kept = all.length === 1 ? all : all.filter((t) => t.length > 1);
  return [...new Set(kept)];
}

const WEIGHTS = { title: 10, tags: 6, description: 4, text: 1 };
const count = (hay, needle) => {
  let n = 0;
  for (let i = hay.indexOf(needle); i !== -1 && n < 20; i = hay.indexOf(needle, i + needle.length)) n++;
  return n;
};

// Every term must appear somewhere in the post (title, tags, summary or text); terms match word prefixes
// and substrings, so "agent" finds "agents". Rank: title > tags > summary > text, then newer first.
export function searchEntries(entries, query, limit = 20) {
  const ts = terms(query);
  if (ts.length === 0) return [];
  const out = [];
  for (const e of entries) {
    const fields = {
      title: fold(e.title),
      tags: fold((e.tags ?? []).join(' ')),
      description: fold(e.description),
      text: fold(e.text),
    };
    let score = 0;
    let all = true;
    for (const t of ts) {
      let s = 0;
      for (const [k, w] of Object.entries(WEIGHTS)) {
        const n = count(fields[k], t);
        if (n) s += k === 'text' ? w * Math.min(n, 5) : w;
      }
      if (!s) { all = false; break; }
      score += s;
    }
    if (!all) continue;
    out.push({ entry: e, score, snippet: snippet(e.text, ts) });
  }
  out.sort((a, b) => b.score - a.score || String(b.entry.date).localeCompare(String(a.entry.date)));
  return out.slice(0, Math.max(1, limit));
}

// A short piece of the text around the first matched term, as parts to render: [{ text, hit }].
// Rendering builds DOM nodes from the parts (textContent), so post text is never inserted as HTML.
export function snippet(text, ts, width = 180) {
  const src = String(text ?? '');
  const low = fold(src);
  const first = ts.map((t) => low.indexOf(t)).filter((i) => i >= 0).sort((a, b) => a - b)[0];
  if (first === undefined) {
    const cut = src.length > width;
    return [{ text: src.slice(0, width).trimEnd() + (cut ? '…' : ''), hit: false }];
  }
  let start = Math.max(0, first - Math.floor(width / 3));
  if (start > 0) {
    const sp = src.indexOf(' ', start);
    if (sp !== -1 && sp < first) start = sp + 1;
  }
  let end = Math.min(src.length, start + width);
  if (end < src.length) {
    const sp = src.lastIndexOf(' ', end);
    if (sp > first) end = sp;
  }
  const piece = src.slice(start, end);
  const lowPiece = low.slice(start, end);
  const marks = [];
  for (const t of ts) {
    for (let i = lowPiece.indexOf(t); i !== -1; i = lowPiece.indexOf(t, i + t.length)) marks.push([i, i + t.length]);
  }
  marks.sort((a, b) => a[0] - b[0]);
  const parts = [];
  let at = 0;
  for (const [a, b] of marks) {
    if (a < at) continue;
    if (a > at) parts.push({ text: piece.slice(at, a), hit: false });
    parts.push({ text: piece.slice(a, b), hit: true });
    at = b;
  }
  if (at < piece.length) parts.push({ text: piece.slice(at), hit: false });
  if (start > 0) parts.unshift({ text: '…', hit: false });
  if (end < src.length) parts.push({ text: '…', hit: false });
  return parts;
}
