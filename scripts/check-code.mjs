// Checks the syntax of the code examples in posts and case studies (cxbyte/cxbyte.github.io#100, epic #98), so a
// broken snippet is caught before an article goes live. Syntax only: no snippet is ever run, and each one reaches
// its tool on standard input, so nothing is written to disk.
//   json                          JSON.parse
//   yaml, yml                     the `yaml` package, every document of the block
//   sh; bash, shell               shellcheck, warnings and up, except the few about whole scripts (SNIPPET_RULES)
//   console                       the commands after `$ ` prompts, as bash; output is ignored
//   go                            gofmt -e, which accepts a list of declarations or statements too; formatting is not judged
//   ts, typescript, js, javascript  the TypeScript compiler, one file at a time, no types
//   python, py                    Python's own compile(), as py_compile does
// Any other language (zsh, which shellcheck can't read, md, text, none) is skipped and counted.
// A block right under the comment <!-- code-check: skip --> is not checked either (#101), only counted.
// Usage: node scripts/check-code.mjs [file|dir ...]    (default: src/content/blog and src/content/case-studies)
// Exit 0 clean, 1 on a syntax error, 2 when the check itself could not run, for instance with a tool missing.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, listBlocks } from './code-blocks.mjs';

// shellcheck warnings that are right for a script and wrong for a snippet: a file it can't follow, as in
// `source ~/.zshrc` (SC1090), a variable set or used in only one of two blocks (SC2034, SC2154), and `cd` without
// `|| exit` (SC2164), which would close the reader's terminal.
const SNIPPET_RULES = 'SC1090,SC2034,SC2154,SC2164';

// run starts a tool with the snippet on standard input; a tool that is missing or killed is never a pass.
function run(cmd, args, input) {
  const r = spawnSync(cmd, args, { input, encoding: 'utf8', timeout: 30_000, maxBuffer: 16 * 1024 * 1024 });
  if (r.error?.code === 'ENOENT') throw new Error(`${cmd} is not installed`);
  if (r.error || r.status === null) throw new Error(`${cmd} did not finish: ${r.error?.message ?? r.signal}`);
  return r;
}

function failed(cmd, r) {
  return new Error(`${cmd} failed (exit ${r.status}): ${(r.stderr || r.stdout).trim().slice(0, 300)}`);
}

// Every check returns [{ line, message }], with line counted from the first line of the snippet.

function json(text) {
  try {
    JSON.parse(text);
    return [];
  } catch (e) {
    return [{ line: text.slice(0, jsonErrorAt(text)).split('\n').length, message: e.message }];
  }
}

// jsonErrorAt finds where JSON.parse gave up, since its message has no position for an unexpected token: the first
// token that JSON does not allow at its place.
function jsonErrorAt(text) {
  const token = /[ \t\n\r]*(?:([{}[\],:])|("(?:[^"\\\u0000-\u001f]|\\(?:["\\/bfnrt]|u[0-9a-fA-F]{4}))*")|(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)(?![\w.+-]))/y;
  const open = []; // the brackets around the current place
  let want = 'value'; // what may come next: value, item (or ]), key, member (a key or }), colon, end (, or a bracket)
  let at = 0;
  for (;;) {
    const start = at + text.slice(at).match(/^[ \t\n\r]*/)[0].length;
    token.lastIndex = at;
    const m = token.exec(text);
    if (!m) return start;
    const [, sign, string] = m;
    const inside = open.at(-1);
    if (want === 'colon') {
      if (sign !== ':') return start;
      want = 'value';
    } else if (want === 'key' || want === 'member') {
      if (string) want = 'colon';
      else if (sign === '}' && want === 'member') {
        open.pop();
        want = 'end';
      } else return start;
    } else if (want === 'end') {
      if (sign === ',' && inside) want = inside === '{' ? 'key' : 'value';
      else if (inside && sign === { '{': '}', '[': ']' }[inside]) open.pop();
      else return start;
    } else if (sign === '{' || sign === '[') {
      open.push(sign);
      want = sign === '{' ? 'member' : 'item';
    } else if (sign === ']' && want === 'item') {
      open.pop();
      want = 'end';
    } else if (sign) return start;
    else want = 'end';
    at = token.lastIndex;
  }
}

async function yaml(text) {
  const { parseAllDocuments } = await import('yaml');
  return parseAllDocuments(text, { prettyErrors: true }).flatMap((doc) =>
    doc.errors.map((e) => ({ line: e.linePos?.[0].line ?? 1, message: e.message.split('\n')[0].replace(/ at line \d+, column \d+:?$/, '') })),
  );
}

function shell(dialect) {
  return (text) => {
    const args = ['--norc', '--format=json', '--severity=warning', `--shell=${dialect}`, `--exclude=${SNIPPET_RULES}`, '-'];
    const r = run('shellcheck', args, `${text}\n`);
    if (r.status > 1) throw failed('shellcheck', r);
    return JSON.parse(r.stdout).map((c) => ({ line: c.line, message: `${c.message} (SC${c.code})` }));
  };
}

// consoleCommands keeps the commands of a terminal session and blanks the output, so line numbers stay. A command
// starts with `$ `; it goes on after a trailing backslash or on `> ` lines right below it. null: no prompt at all.
export function consoleCommands(text) {
  let open = false; // the line above belongs to a command
  let backslash = false;
  let found = false;
  const lines = text.split('\n').map((l) => {
    const prompt = l.match(/^\s*\$ (.*)$/);
    const more = open ? l.match(/^\s*> (.*)$/) : null;
    const command = prompt?.[1] ?? more?.[1] ?? (backslash ? l : null);
    open = command !== null;
    backslash = open && /(?:^|[^\\])(?:\\\\)*\\$/.test(command);
    found ||= open;
    return command ?? '';
  });
  return found ? lines.join('\n') : null;
}

function go(text) {
  // gofmt wants some code, and a snippet of comments alone has nothing to check.
  if (!text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '').trim()) return [];
  // A line directive (//line file:n) would make gofmt report another file and line.
  const r = run('gofmt', ['-e'], `${text.replace(/(\/[/*])line /g, '$1 line ')}\n`);
  if (r.status === 0) return [];
  const errors = [...r.stderr.matchAll(/^<standard input>:(\d+):\d+: (.*)$/gm)];
  if (!errors.length) throw failed('gofmt', r);
  return errors.map((m) => ({ line: Number(m[1]), message: m[2] }));
}

function script(fileName) {
  return async (text) => {
    const { default: ts } = await import('typescript');
    const { diagnostics } = ts.transpileModule(text, {
      fileName,
      reportDiagnostics: true,
      compilerOptions: { target: ts.ScriptTarget.ESNext, module: ts.ModuleKind.ESNext, allowJs: true },
    });
    return diagnostics.map((d) => {
      const line = d.file && d.start !== undefined ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : 1;
      return { line, message: `${ts.flattenDiagnosticMessageText(d.messageText, ' ')} (TS${d.code})` };
    });
  };
}

const PYTHON = `
import json, sys, warnings
warnings.simplefilter("ignore")
try:
    compile(sys.stdin.buffer.read(), "snippet.py", "exec", dont_inherit=True)
    print("[]")
except (SyntaxError, ValueError) as e:
    print(json.dumps([{"line": getattr(e, "lineno", None) or 1, "message": f"{type(e).__name__}: {getattr(e, 'msg', e)}"}]))
`;

function python(text) {
  const r = run('python3', ['-I', '-c', PYTHON], `${text}\n`);
  if (r.status !== 0) throw failed('python3', r);
  return JSON.parse(r.stdout);
}

const bash = shell('bash');
const CHECKS = new Map([
  ['json', json],
  ['yaml', yaml],
  ['yml', yaml],
  ['sh', shell('sh')],
  ['bash', bash],
  ['shell', bash],
  ['go', go],
  ['ts', script('snippet.ts')],
  ['typescript', script('snippet.ts')],
  ['js', script('snippet.js')],
  ['javascript', script('snippet.js')],
  ['python', python],
  ['py', python],
]);

// checkBlock returns the problems of one block, with line numbers of the file, or null when its language is not
// checked. The block is { line, lang, text } from scripts/code-blocks.mjs.
export async function checkBlock({ line, lang, text }) {
  let check = CHECKS.get(lang);
  let code = text;
  if (lang === 'console') {
    check = bash;
    code = consoleCommands(text);
  }
  if (!check || code === null) return null;
  const last = text.split('\n').length;
  // Some tools report the end of the input one line below the snippet: keep it inside the block. One mistake can give
  // several errors on its line (GitHub shows ten per step), so the first one of each line is enough.
  const byLine = new Map();
  for (const p of await check(code)) {
    const at = line + Math.min(p.line, last);
    if (!byLine.has(at)) byLine.set(at, { line: at, message: oneLine(p.message) });
  }
  return [...byLine.values()];
}

// What is printed quotes the post. GitHub reads commands at the start of a log line (::name::) and, in the older form,
// anywhere in it (##[name]), so it all goes on one line and ##[ is broken up.
const oneLine = (s) => s.replace(/\s+/g, ' ').replaceAll('##[', '## [').trim();

// % starts an escape in an annotation.
const escape = (s) => oneLine(s).replace(/%/g, '%25');

export function format({ file, line, lang, message }, ci) {
  return ci
    ? `::error file=${escape(file).replace(/:/g, '%3A').replace(/,/g, '%2C')},line=${line}::${escape(`${lang}: ${message}`)}`
    : oneLine(`${file}:${line}: ${lang}: ${message}`);
}

const counts = (byLang) => {
  const entries = [...byLang].sort(([a], [b]) => a.localeCompare(b));
  const total = entries.reduce((n, [, c]) => n + c, 0);
  return total ? `${total} (${entries.map(([l, c]) => `${l || 'no language'} ${c}`).join(', ')})` : '0';
};

async function main() {
  const targets = process.argv.slice(2);
  const checked = new Map();
  const skipped = new Map(); // by language
  const marked = new Map(); // by the skip comment
  let problems = 0;
  for (const block of await listBlocks(targets.length ? targets : DIRS)) {
    const found = block.skip ? null : await checkBlock(block).catch((e) => {
      throw new Error(`${block.file}:${block.line}: ${block.lang}: ${e.message}`);
    });
    if (block.skip) console.log(oneLine(`${block.file}:${block.line}: ${block.lang}: skipped by marker`));
    const tally = block.skip ? marked : found ? checked : skipped;
    tally.set(block.lang, (tally.get(block.lang) ?? 0) + 1);
    for (const p of found ?? []) {
      console.log(format({ ...block, ...p }, process.env.GITHUB_ACTIONS === 'true'));
      problems++;
    }
  }
  const total = `code blocks checked: ${counts(checked)}; skipped by language: ${counts(skipped)}; skipped by marker: ${counts(marked)}`;
  console.log(oneLine(total));
  if (problems) {
    console.error(`code check failed: ${problems} problem(s)`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch((e) => {
    console.error(oneLine(`code check could not run: ${e.message}`));
    process.exitCode = 2;
  });
}
