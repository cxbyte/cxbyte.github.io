import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { label } from './node-test-rerun.mjs';

const script = fileURLToPath(new URL('./node-test-rerun.mjs', import.meta.url));
const head = "import test from 'node:test'; import { existsSync, writeFileSync } from 'node:fs';\n";
// Fails in the first process, not in the next one.
const once = (mark, bad) => `const first = !existsSync('${mark}'); writeFileSync('${mark}', '');\n${bad}`;

// Writes the files ({name: source}) into a folder of their own and runs the script there on `given`, by default on all.
function run(t, files, given = Object.keys(files)) {
  const dir = mkdtempSync(path.join(tmpdir(), 'node-test-rerun-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(files)) writeFileSync(path.join(dir, name), head + source);
  const summary = path.join(dir, 'summary.md');
  const r = spawnSync(process.execPath, [script, ...given], {
    cwd: dir, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: summary, GITHUB_WORKSPACE: '' },
  });
  return {
    exit: r.status,
    out: r.stdout + r.stderr,
    reruns: [...r.stdout.matchAll(/^--- rerun (.+)$/gm)].map((m) => m[1]),
    warnings: [...r.stdout.matchAll(/^::warning title=Flaky test::(.+)$/gm)].map((m) => m[1]),
    summary: existsSync(summary) ? readFileSync(summary, 'utf8') : '',
  };
}

test('green files run once and leave no mark', (t) => {
  const r = run(t, { 'a.test.mjs': "test('ok', () => {});", 'b.test.mjs': "test('ok', () => {});" });
  assert.deepEqual([r.exit, r.reruns, r.warnings, r.summary], [0, [], [], '']);
});

test('a file that passes on its rerun is flaky: green, annotation and summary', (t) => {
  const r = run(t, {
    'flaky.test.mjs': once('mark', "test('t', () => { if (first) throw new Error('first run'); });"),
    'ok.test.mjs': "test('ok', () => {});",
  });
  assert.equal(r.exit, 0, r.out);
  assert.deepEqual(r.reruns, ['flaky.test.mjs']);
  assert.deepEqual(r.warnings, ['flaky.test.mjs failed and then passed on its rerun']);
  assert.match(r.summary, /### Flaky tests\n[\s\S]*- `flaky\.test\.mjs`\n/);
});

test('a test that fails twice fails the job, next to a flaky one', (t) => {
  const r = run(t, {
    'bad.test.mjs': "test('t', () => { throw new Error('always'); });",
    'flaky.test.mjs': once('mark', "test('t', async (t) => { await t.test('inner', () => { if (first) throw new Error('x'); }); });"),
  });
  assert.equal(r.exit, 1);
  assert.deepEqual(r.reruns.sort(), ['bad.test.mjs', 'flaky.test.mjs']);
  assert.deepEqual(r.warnings, ['flaky.test.mjs failed and then passed on its rerun']);
});

test('a crash and a file that does not load are never flaky', (t) => {
  for (const [name, source] of Object.entries({
    load: once('mark', "if (first) throw new Error('load');\ntest('t', () => {});"),
    import: "import './missing.mjs';",
    exit: once('mark', "test('t', () => { if (first) process.exit(3); });"),
    late: once('mark', "test('t', () => {});\nif (first) setTimeout(() => { throw new Error('late'); }, 20);"),
    failThenExit: once('mark', "test('t', () => { if (first) throw new Error('x'); });\ntest('u', () => { if (first) process.exit(3); });"),
    failThenExitLate: once('mark', "test('t', () => { if (first) throw new Error('x'); });\ntest('u', async () => { if (first) { await new Promise((r) => setTimeout(r, 300)); process.exit(1); } });"),
    failThenKilled: once('mark', "test('t', () => { if (first) throw new Error('x'); });\ntest('u', async () => { if (first) { await new Promise((r) => setTimeout(r, 300)); process.kill(process.pid, 'SIGKILL'); } });"),
    failThenThrow: once('mark', "test('t', () => { if (first) throw new Error('x'); });\nif (first) setTimeout(() => { throw new Error('late'); }, 100);"),
    rejection: once('mark', "if (first) Promise.reject(new Error('stray'));\ntest('t', () => { if (first) throw new Error('x'); });"),
    exitZero: once('mark', "test('t', () => {});\ntest('u', async () => { if (first) { await new Promise((r) => setTimeout(r, 300)); process.exit(0); } });"),
    killed: once('mark', "test('t', () => { if (first) process.kill(process.pid, 'SIGKILL'); });"),
  })) {
    const r = run(t, { [`${name}.test.mjs`]: source });
    assert.deepEqual([r.exit, r.reruns, r.warnings], [1, [], []], `${name}\n${r.out}`);
  }
});

test('a failed test that the rerun skips or no longer has is not flaky', (t) => {
  for (const source of [
    "test('t', { skip: !first }, () => { throw new Error('x'); });",
    "if (first) test('t', () => { throw new Error('x'); }); else test('other', () => {});",
  ]) {
    const r = run(t, { 'a.test.mjs': once('mark', source) });
    assert.deepEqual([r.exit, r.reruns, r.warnings], [1, ['a.test.mjs'], []], r.out);
  }
});

test('when Node itself is killed or interrupted, a flaky file does not make the job green', (t) => {
  for (const signal of ['SIGKILL', 'SIGINT']) {
    const r = run(t, {
      'a.test.mjs': once('mark', "test('t', () => { if (first) throw new Error('x'); });"),
      // Two tests are over, and Node has told so, before the signal; their name must not pass for an empty file.
      'b.test.mjs': `test('b.test.mjs', () => {});\ntest('b.test.mjs', () => new Promise((r) => setTimeout(r, 200)));\ntest('t', async () => { await new Promise((r) => setTimeout(r, 1500)); process.kill(process.ppid, '${signal}'); await new Promise((r) => setTimeout(r, 500)); });`,
    });
    assert.equal(r.exit, 1, `${signal}\n${r.out}`);
  }
});

test('a failed hook of a suite fails the job, though Node ends with 0', (t) => {
  const suite = (when) => `test.describe('A', () => { test.after(() => { if (${when}) throw new Error('hook'); }); test('x', () => {}); });`;
  assert.equal(run(t, { 'a.test.mjs': suite('true') }).exit, 1);
  const r = run(t, { 'a.test.mjs': once('mark', suite('first')) });
  assert.deepEqual([r.exit, r.warnings.length], [0, 1], r.out);
});

test('suites, hooks, skipped and todo tests and an empty file are green', (t) => {
  const r = run(t, {
    'a.test.mjs': "test.describe('A', () => { test.before(() => {}); test.after(() => {}); test('x', () => {}); test('s', { skip: true }, () => {}); test('t', { todo: true }, () => { throw new Error('todo'); }); });",
    'b.test.mjs': "test('p', async (t) => { await t.test('q', () => {}); });",
    'empty.test.mjs': '',
    'helper.mjs': "export const check = () => test('from a helper', () => {});",
    'c.test.mjs': "const { check } = await import('./helper.mjs'); check();",
  }, ['a.test.mjs', 'b.test.mjs', 'empty.test.mjs', 'c.test.mjs']);
  assert.deepEqual([r.exit, r.reruns], [0, []], r.out);
});

test('a test is known by its suites: another one with the same name does not stand in for it', (t) => {
  const r = run(t, {
    'a.test.mjs': once('mark', "test.describe('A', () => { test('x', { skip: !first }, () => { throw new Error('x'); }); });\ntest.describe('B', () => { test('x', () => {}); });"),
  });
  assert.deepEqual([r.exit, r.warnings], [1, []], r.out);
});

test('a failed test of a helper module fails the job: rerun alone, the helper would prove nothing', (t) => {
  const r = run(t, {
    'helper.mjs': "test('from a helper', () => { if (globalThis.bad) throw new Error('x'); });",
    'a.test.mjs': "globalThis.bad = true; await import('./helper.mjs');",
  }, ['a.test.mjs']);
  assert.deepEqual([r.exit, r.reruns, r.warnings], [1, [], []], r.out);
});

test('a test file that another one imports: its failure there is not flaky', (t) => {
  const r = run(t, {
    'h.test.mjs': "test('h', () => { if (globalThis.bad) throw new Error('x'); });",
    'a.test.mjs': "globalThis.bad = true; await import('./h.test.mjs');",
  });
  assert.deepEqual([r.exit, r.reruns, r.warnings], [1, [], []], r.out);
});

test('no files and no tests are errors, not green', (t) => {
  assert.equal(run(t, {}).exit, 2);
  assert.equal(run(t, { 'empty.test.mjs': '' }).exit, 2);
});

test('a missing file fails, alone and next to a green one', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'node-test-rerun-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(path.join(dir, 'ok.test.mjs'), `${head}test('ok', () => {});`);
  for (const files of [['nope.test.mjs'], ['ok.test.mjs', 'nope.test.mjs']]) {
    assert.equal(spawnSync(process.execPath, [script, ...files], { cwd: dir }).status, 1, files.join(' '));
  }
});

test('files are named from the repo root', () => {
  assert.equal(label('/w/site/mcp/test/server.test.mjs', '/w/site'), 'mcp/test/server.test.mjs');
});
