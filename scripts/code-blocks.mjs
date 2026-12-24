// Lists the fenced code blocks of every post and case study (cxbyte/cxbyte.github.io#99, epic #98).
// The Markdown is read by satteri, the parser Astro builds the site with, so a block here is a block on the page:
// ``` and ~~~ fences of any length, inside lists and quotes too. Indented code, a fence inside an HTML comment and
// front matter are not fenced blocks. Nothing is executed.
// Usage: node scripts/code-blocks.mjs [--json] [file|dir ...]    (default: the two collections)
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { markdownToMdast } from 'satteri';

export const DIRS = ['src/content/blog', 'src/content/case-studies'];

// On the line right before a fence, this comment takes the block out of the syntax check (#101).
const SKIP = /<!--\s*code-check:\s*skip\s*-->\s*$/;

// codeBlocks returns [{ line, lang, text }], with skip: true on a block marked with the comment above, for one Markdown source, in order. line is the line of the opening fence
// (1-based), so line n of text is line + n of the file. lang is the first word of the info string in lower case,
// '' when there is none (cut at any whitespace: an entity like &#10; in the info string is decoded). text has the container's indentation removed and no final newline.
export function codeBlocks(src) {
  const lines = src.split(/\r\n|\r|\n/); // the parser's own line endings, or the line numbers drift
  const blocks = [];
  const walk = (node, before) => {
    if (node.type === 'code') {
      const { line, column } = node.position.start;
      // Indented code has the same node type, but starts with its spaces, not with ``` or ~~~.
      if (/^(?:```|~~~)/.test(lines[line - 1].slice(column - 1))) {
        const block = { line, lang: (node.lang ?? '').trim().split(/\s/)[0].toLowerCase(), text: node.value.replace(/\r\n?/g, '\n') };
        if (before?.type === 'html' && before.position.end.line === line - 1 && SKIP.test(before.value)) block.skip = true;
        blocks.push(block);
      }
    }
    (node.children ?? []).forEach((child, i, all) => walk(child, all[i - 1]));
  };
  walk(markdownToMdast(src, { features: { frontmatter: true } }));
  return blocks;
}

// blocksInFile returns the blocks of one file, each with the path as given.
export async function blocksInFile(file) {
  return codeBlocks(await readFile(file, 'utf8')).map((b) => ({ file, ...b }));
}

// markdownFiles lists the posts of a folder, subfolders too, sorted; a file is returned as it is. Files starting with
// "_" (the templates) are not posts.
export async function markdownFiles(target) {
  if ((await stat(target)).isFile()) return [target];
  const names = await readdir(target, { recursive: true });
  return names
    .filter((n) => /\.(md|mdx)$/.test(n) && !path.basename(n).startsWith('_'))
    .sort()
    .map((n) => path.join(target, n));
}

// listBlocks returns the blocks of every post under the given files and folders.
export async function listBlocks(targets = DIRS) {
  const files = (await Promise.all(targets.map(markdownFiles))).flat();
  return (await Promise.all(files.map(blocksInFile))).flat();
}

async function main() {
  const args = process.argv.slice(2);
  const targets = args.filter((a) => a !== '--json');
  const blocks = await listBlocks(targets.length ? targets : DIRS);
  if (args.includes('--json')) {
    console.log(JSON.stringify(blocks, null, 2));
    return;
  }
  for (const b of blocks) {
    const n = b.text ? b.text.split('\n').length : 0;
    console.log(`${b.file}:${b.line}: ${b.lang || '(no language)'}, ${n} line(s)${b.skip ? ', code-check: skip' : ''}`);
  }
  console.log(`${blocks.length} code block(s)`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
