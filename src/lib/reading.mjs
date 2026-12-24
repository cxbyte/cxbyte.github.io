// Reading time (#126) and the table of contents (#125) of a post, both worked out at build time.
export const WORDS_PER_MINUTE = 220;
// A post gets a table of contents when it has at least this many words of prose and this many ## sections.
export const TOC_MIN_WORDS = 1200;
export const TOC_MIN_SECTIONS = 4;

// Words a reader reads in a Markdown body: fenced code, images, link addresses and HTML comments don't count.
export function countWords(markdown) {
  const prose = markdown
    .replace(/^( *)(`{3,}|~{3,})[^\n]*\n[\s\S]*?^ *\2[`~]* *$/gm, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\]\([^)]*\)/g, ']');
  return prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

export const readingMinutes = (markdown) => Math.max(1, Math.round(countWords(markdown) / WORDS_PER_MINUTE));

// headings: what Astro's render() returns, [{ depth, slug, text }]. An empty list means no table of contents.
export function tocEntries(markdown, headings) {
  const sections = headings.filter((h) => h.depth === 2);
  return sections.length >= TOC_MIN_SECTIONS && countWords(markdown) >= TOC_MIN_WORDS ? sections : [];
}
