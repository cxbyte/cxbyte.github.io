import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeBlocks } from './code-blocks.mjs';
import { checkBlock, consoleCommands, format } from './check-code.mjs';

const src = (...lines) => lines.join('\n');
// A test whose tool is missing is skipped on a laptop, never in CI.
const needs = (cmd, ...args) => ({ skip: !process.env.CI && spawnSync(cmd, args).error ? `${cmd} is not installed` : false });
const shellcheck = needs('shellcheck', '--version');
const gofmt = needs('gofmt', '-h');
const python3 = needs('python3', '--version');

// check runs the check on a block in the middle of a post: three lines stand before the first line of the snippet.
const check = (lang, ...lines) => checkBlock(codeBlocks(src('Text', '', '```' + lang, ...lines, '```'))[0]);
const ok = async (lang, ...lines) => assert.deepEqual(await check(lang, ...lines), []);
// bad wants the first problem on that line of the snippet, with a message that matches.
const bad = async (lang, line, re, ...lines) => {
  const [first] = await check(lang, ...lines);
  assert.ok(first, `${lang}: no problem found`);
  assert.equal(first.line, 3 + line);
  assert.match(first.message, re);
};

test('json', async () => {
  await ok('json', '{', '  "a": [1, 2]', '}');
  await bad('json', 3, /JSON/, '{', '  "a": 1,', '}');
  await bad('json', 2, /JSON/, '{', '  "a": 1');
});

test('json: the line of the first wrong token, whatever JSON.parse says about it', async () => {
  const at = (line, ...lines) => bad('json', line, /JSON/, ...lines);
  await at(2, '{', '  "a": [1, 2,],', '  "b": 1', '}');
  await at(2, '{', '  "name": \'x\',', '  "b": 1', '}');
  await at(2, '{', '  "a": True,', '  "b": " at position 0"', '}');
  await at(2, '[', '  01,', '  2', ']');
  await at(2, '{', '  // a comment', '  "a": 1', '}');
  await at(3, '{', '  "a": {"b": [{}, []]},', '  c: 1', '}');
  await at(2, '{', '  "a" 1,', '  "b": 1', '}');
  await at(2, '{', '  "a": 1]', '}');
  await at(2, '{', '  "a": "open', '}');
  await at(3, '{"a": 1}', '', '{"a": 2}');
  await at(1, '');
});

test('yaml', async () => {
  await ok('yaml', 'on:', '  push:', '    branches: [main]', '---', 'second: document');
  await bad('yaml', 3, /./, 'a:', '  b: 1', ' c: 2');
  await bad('yml', 2, /unique/, 'a: 1', 'a: 2');
  await bad('yaml', 3, /./, 'a: 1', '---', 'b: [1');
});

test('sh, bash and shell', shellcheck, async () => {
  await ok('sh', 'if [ -f x ]; then', '  echo hi', 'fi');
  await bad('sh', 1, /SC\d+/, 'echo "open');
  await bad('sh', 1, /SC\d+/, 'if true; then', 'echo hi'); // named at the `if` left open
  await ok('bash', 'if [[ -f x ]]; then echo hi; fi');
  await ok('shell', 'if [[ -f x ]]; then echo hi; fi');
  await bad('sh', 1, /SC3010/, 'if [[ -f x ]]; then echo hi; fi'); // [[ is not in POSIX sh
});

test('shell warnings about whole scripts are not errors in a snippet', shellcheck, async () => {
  await ok('sh', 'cd ~/project');
  await ok('sh', 'NAME=value');
  await ok('sh', 'echo "$name"');
  await ok('bash', 'source ~/.zshrc');
  await bad('sh', 1, /SC2045/, 'for f in $(ls); do echo "$f"; done');
});

test('console: only the commands are checked, on their own lines', shellcheck, async () => {
  assert.equal(consoleCommands(src('$ echo a \\', '    b', 'a b', "$ cat <<'E'", '> it', '> E', "it's output", '> not a command')), src('echo a \\', '    b', '', "cat <<'E'", 'it', 'E', '', ''));
  assert.equal(consoleCommands('just output'), null);
  await ok('console', '$ echo hi', "hi, that's (output", '$ ls');
  await bad('console', 3, /SC\d+/, '$ echo hi', 'hi', '$ echo "open');
  assert.equal(await check('console', "only (output"), null);
});

test('go: files, declarations and statements', gofmt, async () => {
  await ok('go', 'package main', '', 'func main() {}');
  await ok('go', 'type A struct {', 'B int }'); // not formatted, still valid
  await ok('go', 'x := 1', 'if err != nil {', '\treturn err', '}');
  await bad('go', 4, /expected/, 'package main', '', 'func main() {', '\tx := (1', '}');
  await bad('go', 2, /expected/, 'x := 1', 'y := )');
  await ok('go', '// Output: 3', '/* and', 'more */');
  await bad('go', 3, /expected/, '//line ::add-mask::a:9', '/*line b.go:7*/', 'x := )');
  assert.equal((await check('go', 'func f() {}', '', 'f()')).length, 2, 'one problem per line');
  assert.ok((await check('go', 'func main() {'))[0].line <= 4, 'the end of the input stays inside the block');
});

test('ts and js', async () => {
  await ok('ts', 'const a: number = await load(missing);');
  await ok('ts', "import { x } from './nowhere';", 'export const y = x as string;');
  await bad('ts', 2, /TS\d+/, 'const a = 1;', 'const b = ;');
  await bad('typescript', 1, /TS\d+/, 'function f( {');
  await ok('js', 'const a = await fetch("/x");');
  await bad('js', 1, /TS\d+/, 'const a: number = 1;'); // types are not JavaScript
  await bad('javascript', 2, /TS\d+/, 'if (a) {', '  b(');
});

test('python', python3, async () => {
  await ok('python', 'def f(x):', '    return missing(x)');
  await bad('python', 2, /SyntaxError/, 'x = 1', 'y = = 2');
  await bad('py', 2, /IndentationError/, 'def f():', 'return 1');
});

test('nothing is executed', { skip: shellcheck.skip || python3.skip }, async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'check-code-'));
  const file = path.join(dir, 'ran');
  try {
    await ok('python', `open(${JSON.stringify(file)}, "w").close()`);
    await ok('sh', `touch "${file}"`);
    await ok('js', `import("node:fs").then((fs) => fs.writeFileSync(${JSON.stringify(file)}, ""));`);
    await assert.rejects(import('node:fs/promises').then((fs) => fs.stat(file)));
  } finally {
    await rm(dir, { recursive: true });
  }
});

test('other languages are not checked', async () => {
  for (const lang of ['zsh', 'md', 'text', 'xml', '', 'constructor']) assert.equal(await check(lang, '{{{ ('), null);
});

test('format: plain line and GitHub annotation', () => {
  const p = { file: 'a,b.md', line: 7, lang: 'json', message: '100% wrong\nhere' };
  assert.equal(format(p, false), 'a,b.md:7: json: 100% wrong here');
  assert.equal(format(p, true), '::error file=a%2Cb.md,line=7::json: 100%25 wrong here');
});

test('the command: exit 0 clean, 1 with file and line of each error, 2 when a tool or a folder is missing', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'check-code-'));
  const script = fileURLToPath(new URL('./check-code.mjs', import.meta.url));
  const command = (target, env = {}) => {
    const r = spawnSync(process.execPath, [script, target], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '', ...env } });
    return { status: r.status, out: r.stdout + r.stderr };
  };
  try {
    await writeFile(path.join(dir, 'good.md'), src('```json', '{}', '```', '', '```md', '# x', '```'));
    let r = command(dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /checked: 1 \(json 1\); skipped by language: 1 \(md 1\); skipped by marker: 0/);

    await writeFile(path.join(dir, 'marked.md'), src('<!-- code-check: skip -->', '```json', '{ ... }', '```'));
    r = command(dir);
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /checked: 1 \(json 1\); .*skipped by marker: 1 \(json 1\)/);
    assert.ok(r.out.includes(`${path.join(dir, 'marked.md')}:2: json: skipped by marker`), r.out);

    const post = path.join(dir, 'post.md');
    await writeFile(post, src('---', 'title: x', '---', '', '- step', '', '  ```json', '  {"a": 1,}', '  ```', '', '```yaml', 'a: [', '```'));
    r = command(dir);
    assert.equal(r.status, 1, r.out);
    assert.ok(r.out.includes(`${post}:8: json: `), r.out);
    assert.ok(r.out.includes(`${post}:12: yaml: `), r.out);
    assert.ok(command(dir, { GITHUB_ACTIONS: 'true' }).out.includes(`::error file=${post},line=8::json: `));

    await writeFile(post, src('```sh', 'ls', '```'));
    r = command(dir, { PATH: dir });
    assert.equal(r.status, 2, r.out);
    assert.ok(r.out.includes(`${post}:1: sh: shellcheck is not installed`), r.out);

    // Nothing from a post can start a line of the log, where GitHub reads commands.
    await writeFile(post, src('```x&#10;::error::a', '```', '', '```x##[add-mask]e', '```', '', '```json', '{"a": "', '::error::b"}', '```'));
    r = command(dir, { GITHUB_ACTIONS: 'true' });
    assert.equal(r.status, 1, r.out);
    assert.deepEqual(r.out.match(/^::.*$/gm).map((l) => l.slice(0, 13)), ['::error file=']);
    assert.ok(!r.out.includes('##['), r.out);
    assert.equal(command(path.join(dir, 'missing')).status, 2);
  } finally {
    await rm(dir, { recursive: true });
  }
});
