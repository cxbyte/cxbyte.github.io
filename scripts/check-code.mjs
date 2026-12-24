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
// Usage: node scripts/check-code.mjs [file|dir ...]    (default: src/content/blog and src/content/case-studies)
// Exit 0 clean, 1 on a syntax error, 2 when the check itself could not run, for instance with a tool missing.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIRS, listBlocks } from './code-blocks.mjs';

// shellcheck warnings that are right for a script and wrong for a snippet: a variable set or used in only one of two
// blocks (SC2034, SC2154), and `cd` without `|| exit` (SC2164), which would close the reader's terminal.
const SNIPPET_RULES = 'SC2034,SC2154,SC2164';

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
    const position = e.message.match(/ at position (\d+)/)?.[1];
    // No position: the snippet ends too early, so the last line is the place.
    const before = position === undefined ? text : text.slice(0, Number(position));
    return [{ line: before.split('\n').length, message: e.message }];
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
  const r = run('gofmt', ['-e'], `${text}\n`);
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
  // Some tools report the end of the input one line below the snippet: keep it inside the block.
  return (await check(code)).map((p) => ({ line: line + Math.min(p.line, last), message: p.message }));
}

// In an annotation a line break would end the command, and % starts an escape.
const escape = (s) => s.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');

export function format({ file, line, lang, message }, ci) {
  return ci
    ? `::error file=${escape(file).replace(/:/g, '%3A').replace(/,/g, '%2C')},line=${line}::${escape(`${lang}: ${message}`)}`
    : `${file}:${line}: ${lang}: ${message}`;
}

const counts = (byLang) => {
  const entries = [...byLang].sort(([a], [b]) => a.localeCompare(b));
  const total = entries.reduce((n, [, c]) => n + c, 0);
  return total ? `${total} (${entries.map(([l, c]) => `${l || 'no language'} ${c}`).join(', ')})` : '0';
};

async function main() {
  const targets = process.argv.slice(2);
  const checked = new Map();
  const skipped = new Map();
  let problems = 0;
  for (const block of await listBlocks(targets.length ? targets : DIRS)) {
    const found = await checkBlock(block);
    const tally = found ? checked : skipped;
    tally.set(block.lang, (tally.get(block.lang) ?? 0) + 1);
    for (const p of found ?? []) {
      console.log(format({ ...block, ...p }, process.env.GITHUB_ACTIONS === 'true'));
      problems++;
    }
  }
  console.log(`code blocks checked: ${counts(checked)}; skipped: ${counts(skipped)}`);
  if (problems) {
    console.error(`code check failed: ${problems} problem(s)`);
    process.exitCode = 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await main().catch((e) => {
    console.error(`code check could not run: ${e.message}`);
    process.exitCode = 2;
  });
}
