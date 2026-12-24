// Run Node test files and rerun each failed file once, to tell flaky tests from broken ones (#112, as
// cxbyte/avatar#271 does for Python and cxbyte/avatar#175 for Go).
//
// Usage, from the package folder:  node scripts/node-test-rerun.mjs FILE...
//
// 1. Runs every FILE with `node --test`, output as usual.
// 2. Reruns each file with a failed test once, alone, in a fresh process. It is flaky when the rerun is green and every
//    test that had failed passed (skipping it does not count).
// 3. A flaky file is listed under "Flaky tests" in the job summary ($GITHUB_STEP_SUMMARY, when set) and as a warning
//    annotation titled "Flaky test"; `ci-health.py flaky-tests` in cxbyte/avatar reads those, so keep the wording.
// A file that crashed, did not load, was killed or gave no result at all is never flaky and is not rerun.
//
// Never skips a test. Node standard library only.
// Exit 0: everything passed, maybe on the rerun. 1: a test failed twice or a file crashed. 2: no files or no tests.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);

// What Node says about an error outside any test, such as a throw from a timer after the last test.
const STRAY = /triggered an (uncaughtException|unhandledRejection) event/;

// The reporter that step 1 and 2 give to `node --test`: one JSON line per result, crash or finished file.
export default async function* reporter(source) {
  const open = new Map(); // file -> names of the suites and tests around the current one, by nesting
  for await (const { type, data } of source) {
    const line = (o) => JSON.stringify({ file: data.file, ...o }) + '\n';
    if (type === 'test:start') {
      const names = open.get(data.file) ?? [];
      names.length = data.nesting;
      names[data.nesting] = data.name;
      open.set(data.file, names);
    } else if (type === 'test:pass' || type === 'test:fail') {
      const error = data.details?.error;
      yield line({
        kind: 'result',
        ok: type === 'test:pass',
        test: [...(open.get(data.file) ?? []).slice(0, data.nesting), data.name].join(' > '),
        // Node reports a file without tests as one passed test: named after the file, at its very start.
        empty: path.basename(data.name) === path.basename(data.file ?? '') && data.line === 1 && data.column === 1,
        skipped: data.skip !== undefined || data.todo !== undefined,
        // Set only on the entry that Node adds for a whole file whose process ended badly.
        crashed: error?.exitCode !== undefined || error?.signal !== undefined,
      });
    } else if (type === 'test:summary' && data.file) {
      yield line({ kind: 'finished' }); // the file's process got to its end
    } else if (type === 'test:diagnostic' && STRAY.test(data.message)) {
      yield line({ kind: 'stray' });
    }
  }
}

function runTests(files) {
  const dir = mkdtempSync(path.join(tmpdir(), 'node-test-rerun-'));
  try {
    const out = path.join(dir, 'results.jsonl');
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT; // set inside `node --test`, where a nested run would do nothing
    const { status } = spawnSync(process.execPath, [
      '--test',
      '--test-reporter=spec', '--test-reporter-destination=stdout',
      `--test-reporter=${self}`, `--test-reporter-destination=${out}`,
      ...files,
    ], { stdio: 'inherit', env });
    let text = '';
    try {
      text = readFileSync(out, 'utf8');
    } catch {
      // no results at all: `status` says why the run failed
    }
    return { status, results: text.split('\n').filter(Boolean).map((l) => JSON.parse(l)) };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// { failed: Map(file -> Set of tests), crashed: Set(file), seen: Set(file), tests: number of real tests }
// `files` are the ones given to Node. A test defined in a helper module carries the helper's name.
export function read(results, files) {
  const given = new Set(files.map((f) => path.resolve(f)));
  const failed = new Map();
  const crashed = new Set();
  const seen = new Set();
  const finished = new Set();
  const started = new Set(); // files with a test of their own
  let tests = 0;
  for (const r of results) {
    seen.add(r.file);
    if (r.kind === 'finished') finished.add(r.file);
    if (r.kind === 'stray') crashed.add(r.file);
    if (r.kind !== 'result') continue;
    if (!r.crashed && !r.empty) {
      tests += 1;
      started.add(r.file);
    }
    if (r.crashed) crashed.add(r.file);
    else if (!r.ok && !r.skipped) failed.set(r.file, (failed.get(r.file) ?? new Set()).add(r.test));
  }
  // Node does not always say that a process died half-way (after a failed test, or with exit code 0): the missing end does.
  for (const file of started) if (given.has(file) && !finished.has(file)) crashed.add(file);
  return { failed, crashed, seen, tests };
}

// True when a green rerun ran and passed every test that had failed.
export const passedNow = (rerun, file, tests) => {
  const passed = new Set(rerun.results.filter((r) => r.ok && !r.skipped).map((r) => r.test));
  const { failed, crashed } = read(rerun.results, [file]);
  return rerun.status === 0 && failed.size === 0 && crashed.size === 0 && [...tests].every((t) => passed.has(t));
};

// The file as the repo knows it: `mcp/test/server.test.mjs` also when the tests run inside mcp/.
export const label = (file, root = process.env.GITHUB_WORKSPACE || process.cwd()) =>
  path.relative(root, file).split(path.sep).join('/');

function main(files) {
  if (files.length === 0) {
    console.error('usage: node node-test-rerun.mjs FILE...');
    return 2;
  }
  const first = runTests(files);
  const { failed, crashed, seen, tests } = read(first.results, files);
  const silent = files.map((f) => path.resolve(f)).filter((f) => !seen.has(f));
  for (const f of silent) console.error(`node-test-rerun: no result from ${label(f)}`);
  // Status 0 alone is not enough: Node also ends so after a failed `after` hook of a suite.
  if (first.status === 0 && failed.size === 0 && crashed.size === 0 && silent.length === 0) {
    if (tests > 0) return 0;
    console.error('node-test-rerun: no tests found');
    return 2;
  }
  // Node exits 1 when a test failed. Another code (Node itself was killed, a bad option), or a failure that cannot be
  // tied to a file, stays a failure.
  for (const f of crashed) console.error(`node-test-rerun: ${label(f)} crashed or did not run to its end`);
  let broken = ![0, 1].includes(first.status) || crashed.size > 0 || silent.length > 0 || failed.size === 0;
  const flaky = [];
  const given = new Set(files.map((f) => path.resolve(f)));
  for (const [file, names] of failed) {
    if (crashed.has(file)) continue;
    // Rerun alone, a file proves nothing about a test that another file ran: one of a helper module, or of a test file
    // that is also imported (then it has two results). Two tests of the same name can't be told apart either.
    const results = (name) => first.results.filter((r) => r.kind === 'result' && r.file === file && r.test === name).length;
    if (!given.has(file) || [...names].some((name) => results(name) > 1)) {
      broken = true;
      continue;
    }
    console.log(`\n--- rerun ${label(file)}`);
    if (passedNow(runTests([file]), file, names)) flaky.push(label(file));
    else broken = true;
  }
  for (const f of flaky) console.log(`::warning title=Flaky test::${f} failed and then passed on its rerun`);
  if (flaky.length && process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY,
      `### Flaky tests\n\nFailed, then passed on one rerun in a fresh process:\n\n${flaky.map((f) => `- \`${f}\`\n`).join('')}\n`);
  }
  return broken ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === self) process.exitCode = main(process.argv.slice(2));
