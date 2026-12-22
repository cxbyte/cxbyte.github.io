// Weekly external-link report (#72): turns the JSON report of check-links.mjs into the body of one issue and
// opens, updates or closes it with `gh`. "New" = not in the previous run's report (.cache/previous.json).
// Usage: node scripts/external-links-issue.mjs <report.json> <previous.json>
import { readFile, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';

export const TITLE = 'Broken external links';

export function issueBody(report, previous = { bad: [] }) {
  const before = new Set(previous.bad.map((b) => b.url));
  const rows = report.bad.map((b) => `- ${before.has(b.url) ? '' : '**new** '}${b.url} — ${b.why} (${b.verdict === 'dead' ? 'dead' : 'unreachable, may be flaky'}; on \`${b.page}\`)`);
  return `${report.bad.length} of ${report.checked} external links did not answer in the weekly check.\n\n${rows.join('\n')}\n\nA link a bot cannot open but a browser can goes into \`scripts/external-links-allow.txt\`. This issue is rewritten by the weekly run and closed when the list is empty.\n`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [reportFile, previousFile] = process.argv.slice(2);
  const report = JSON.parse(await readFile(reportFile, 'utf8'));
  const previous = JSON.parse(await readFile(previousFile, 'utf8').catch(() => '{"bad":[]}'));
  const gh = (...a) => execFileSync('gh', a, { encoding: 'utf8' }).trim();
  const open = JSON.parse(gh('issue', 'list', '--state', 'open', '--search', `"${TITLE}" in:title`, '--json', 'number,title')).find((i) => i.title === TITLE);
  if (report.bad.length === 0) {
    if (open) gh('issue', 'close', String(open.number), '--comment', 'All external links answer again.');
  } else if (open) {
    await writeFile('.cache/body.md', issueBody(report, previous));
    gh('issue', 'edit', String(open.number), '--body-file', '.cache/body.md');
  } else {
    await writeFile('.cache/body.md', issueBody(report, previous));
    gh('issue', 'create', '--title', TITLE, '--body-file', '.cache/body.md');
  }
  await writeFile(previousFile, JSON.stringify(report));
}
