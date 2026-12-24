// Reading time (#126) and the table of contents (#125) of a post, both worked out at build time.
export const WORDS_PER_MINUTE = 220;
// A post gets a table of contents when it has at least this many words of prose and this many ## sections.
export const TOC_MIN_WORDS = 1200;
export const TOC_MIN_SECTIONS = 4;

// Words a reader reads in the rendered HTML of a post: code blocks and images (tags, so no alt text) don't count.
// HTML, not Markdown: the parser has already told code from prose, whatever way the block was written.
export function countWords(html) {
  const prose = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(pre|script|style)\b[\s\S]*?<\/\1>/g, ' ')
    .replace(/<(?:"[^"]*"|'[^']*'|[^>"'])*>/g, ' ');
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export const readingMinutes = (html) => Math.max(1, Math.round(countWords(html) / WORDS_PER_MINUTE));

// headings: what Astro's render() returns, [{ depth, slug, text }]. An empty list means no table of contents.
// The heading that Markdown adds above footnotes is not a section.
export function tocEntries(html, headings) {
  const sections = headings.filter((h) => h.depth === 2 && h.slug !== 'footnote-label');
  return sections.length >= TOC_MIN_SECTIONS && countWords(html) >= TOC_MIN_WORDS ? sections : [];
}
