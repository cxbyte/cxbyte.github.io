import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { assess, median, staticServer, validateBudget } from './check-lighthouse.mjs';

const T = { performance: 0.9, accessibility: 0.9 };

test('median of odd and even lists, order does not matter', () => {
  assert.equal(median([0.9, 1, 0.5]), 0.9);
  assert.equal(median([1, 0.8]), 0.9);
  assert.equal(median([0.7]), 0.7);
});

test('scores at or above the budget pass', () => {
  const r = assess({ '/': { performance: [1, 1, 0.95], accessibility: [0.94, 0.94, 0.94] } }, T);
  assert.deepEqual(r.failures, []);
  assert.equal(r.rows.length, 2);
  assert.equal(assess({ '/': { performance: [0.9], accessibility: [0.9] } }, T).failures.length, 0); // exactly at the budget
});

test('a drop below the budget fails and names the page, category and runs', () => {
  const r = assess({ '/blog/': { performance: [0.6, 0.62, 0.61], accessibility: [0.95, 0.95, 0.95] } }, T);
  assert.equal(r.failures.length, 1);
  assert.match(r.failures[0], /\/blog\/: performance 0\.61 is below the budget 0\.90/);
});

test('one noisy run does not fail the page (median), but two bad ones do', () => {
  assert.deepEqual(assess({ '/': { performance: [1, 0.5, 1], accessibility: [1, 1, 1] } }, T).failures, []);
  assert.equal(assess({ '/': { performance: [0.5, 0.5, 1], accessibility: [1, 1, 1] } }, T).failures.length, 1);
});

test('a missing or null score fails instead of passing silently', () => {
  assert.match(assess({ '/': { performance: [], accessibility: [1] } }, T).failures[0], /no performance score/);
  assert.match(assess({ '/': { performance: [null], accessibility: [1] } }, T).failures[0], /no performance score/);
});

test('the budget file in the repo is valid; bad budgets are rejected', async () => {
  const b = JSON.parse(await readFile(new URL('./lighthouse-budget.json', import.meta.url), 'utf8'));
  assert.deepEqual(validateBudget(b), []);
  assert.ok(validateBudget({ ...b, lighthouse: 'latest' }).length);
  assert.ok(validateBudget({ ...b, urls: ['blog'] }).length);
  assert.ok(validateBudget({ ...b, thresholds: { performance: 0.9 } }).length);
  assert.ok(validateBudget({ ...b, thresholds: { performance: 0, accessibility: 0.9 } }).length);
  assert.ok(validateBudget({ ...b, runs: 0 }).length);
});

test('static server: serves files and directory indexes, refuses paths outside the root', async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'lhroot-'));
  await mkdir(path.join(root, 'blog'));
  await writeFile(path.join(root, 'index.html'), 'home');
  await writeFile(path.join(root, 'blog', 'index.html'), 'blog');
  await writeFile(path.join(path.dirname(root), 'secret.txt'), 'nope');
  const s = staticServer(root);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${s.address().port}`;
  try {
    assert.equal(await (await fetch(`${base}/`)).text(), 'home');
    assert.equal(await (await fetch(`${base}/blog/`)).text(), 'blog');
    assert.equal((await fetch(`${base}/missing`)).status, 404);
    assert.notEqual(await (await fetch(`${base}/..%2fsecret.txt`)).text(), 'nope');
  } finally {
    s.close();
  }
});
