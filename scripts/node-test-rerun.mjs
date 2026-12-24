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
// A file that crashed, did not load or was killed is never flaky and is not rerun.
//
// Never skips a test. Node standard library only.
// Exit 0: everything passed, maybe on the rerun. 1: a test failed twice or a file crashed. 2: no files or no tests.
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url);

// The reporter that step 1 and 2 give to `node --test`: one JSON line per result.
export default async function* reporter(source) {
  for await (const { type, data } of source) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    const error = data.details?.error;
    yield JSON.stringify({
      ok: type === 'test:pass',
      file: data.file,
      test: `${data.nesting} ${data.name}`,
      name: data.name,
      skipped: data.skip !== undefined || data.todo !== undefined,
      // Set only on the entry that Node adds for a whole file whose process ended badly.
      crashed: error?.exitCode !== undefined || error?.signal !== undefined,
    }) + '\n';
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

// { failed: Map(file -> Set of test keys), crashed: Set(file), tests: number of real tests }
export function read(results) {
  const failed = new Map();
  const crashed = new Set();
  let tests = 0;
  for (const r of results) {
    // Node reports a file without tests as one passed test named after the file.
    const wholeFile = r.crashed || (r.ok && r.file && path.basename(r.file) === path.basename(r.name));
    if (!wholeFile) tests += 1;
    if (r.crashed) crashed.add(r.file);
    else if (!r.ok && !r.skipped) failed.set(r.file, (failed.get(r.file) ?? new Set()).add(r.test));
  }
  return { failed, crashed, tests };
}

// True when a green rerun ran and passed every test that had failed.
export const passedNow = (rerun, tests) => {
  const passed = new Set(rerun.results.filter((r) => r.ok && !r.skipped).map((r) => r.test));
  return rerun.status === 0 && [...tests].every((t) => passed.has(t));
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
  const { failed, crashed, tests } = read(first.results);
  if (first.status === 0) {
    if (tests > 0) return 0;
    console.error('node-test-rerun: no tests found');
    return 2;
  }
  // A failure this script cannot tie to a file (a bad option, Node itself) stays a failure.
  let broken = crashed.size > 0 || failed.size === 0;
  const flaky = [];
  for (const [file, names] of failed) {
    if (crashed.has(file)) continue;
    console.log(`\n--- rerun ${label(file)}`);
    if (passedNow(runTests([file]), names)) flaky.push(label(file));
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
