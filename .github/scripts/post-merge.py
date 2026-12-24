# source: cxbyte/avatar .github/scripts/post-merge.py 8755cfc370d3a8f9eedf9b09fdfc357785e67d35
#!/usr/bin/env python3
"""Check main after a merge, and roll a broken merge back (cxbyte/avatar#135, #136). Rules: rules/post-merge.md.

The canonical copy lives in cxbyte/avatar; cxbyte/mcp-hub, cxbyte/business-wizard and cxbyte/cxbyte.github.io
carry the same file (their workflows cannot read the private avatar repo). Change it here first, then copy.

  report <owner/repo>                    in GitHub Actions (.github/workflows/post-merge.yml), after CI or the
                                         Pages deploy finished on the default branch. Env: SHA, CONCLUSION,
                                         RUN_ID, RUN_ATTEMPT, RUN_URL, KIND (ci | site | hub), GH_TOKEN.
                                         Posts or updates one result comment on the merged PR; on a failure opens
                                         a `post-merge-failed` issue, on a later pass closes it as flaky.
  status <owner/repo> <PR>               reads that comment: prints pass | fail | pending.
  revert <owner/repo> <PR> --repo-dir D  for a Claude thread: guards, one re-run, then a revert branch and PR.
                [--dry-run]
  hub-probe                              one hub check, as `report` does it for KIND=hub; prints one line.
                                         Exit 0 verified up, 1 down, 6 service token not accepted, 7 shallow only
                                         (no token; Cloudflare answered).

Exit codes: 0 pass / nothing to do / revert PR opened; 1 fail (report, status); 2 error; 3 pending (no result
yet); 4 re-run started, run `status` again when it finished; 5 needs Andrey (article PR, a second revert in a
row, or the failure is not caused by the merge).
Hub check (avatar#202): with HUB_ACCESS_CLIENT_ID and HUB_ACCESS_CLIENT_SECRET in env (a Cloudflare Access service
token, from GitHub Actions secrets), GET /version goes through the tunnel to the hub itself: 200 with a JSON `version`
is "verified up", no answer or 5xx is "down", anything else (Access login redirect, 401/403, the hub's 404) is
"token not accepted". Without the token the old shallow probe runs: Cloudflare Access answering with a redirect or
4xx counts as "the hub answers" (only 000 and 5xx count as down), and the result says the tunnel was not verified.
The token is sent only as request headers to HUB_URL; it is never printed, logged or put in a comment.
The site is probed without a token.
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

OK, FAIL, ERROR, PENDING, RERUN, NEEDS_ANDREY = 0, 1, 2, 3, 4, 5
TOKEN_REJECTED, SHALLOW_ONLY = 6, 7  # hub-probe only
COMMENT_MARK = re.compile(r"<!-- post-merge-check sha=([0-9a-f]{7,40}) result=(pass|fail|skipped) revert=(yes|no)"
                          r"(?: run=(\d+) attempt=(\d+))? -->")
ISSUE_MARK = "<!-- post-merge-failure sha={sha} -->"
REVERT_MARK = "<!-- post-merge-revert of={sha} -->"
LABEL = "post-merge-failed"
LABEL_COLOR = "B60205"
LABEL_DESC = "main broke after a merge (cxbyte/avatar rules/post-merge.md)"
PRIORITIES = ("P1", "P2", "P3")
CLOSES = re.compile(r"(?i)\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+(?:([\w.-]+/[\w.-]+))?#(\d+)")
SITE = os.environ.get("SITE_URL", "https://cxbyte.com")
HUB = os.environ.get("HUB_URL", "https://mcp.cxbyte.com/")
SITE_BASE_PATHS = ["/", "/blog/", "/projects/", "/about/", "/cv/", "/rss.xml"]
ARTICLE_DIR = "src/content/blog/"
MERGE_FAULT = {"failure", "timed_out"}
SKIPPED = {"cancelled", "skipped"}
PROBE_TRIES, PROBE_WAIT = 3, 30  # a fresh Pages deploy or a hub restart can take a minute
API_WAITS = (5, 15)  # seconds before the second and the third try of a dropped GitHub call
# gh's stderr when the connection dropped before the answer (Go's «Patch "https://...": unexpected EOF») or inside it
# (a bare «unexpected EOF»), and for a 5xx: «gh: Bad Gateway (HTTP 502)», or «gh: HTTP 502» when the body is not JSON
DROPPED = re.compile(r'(?m)^(?:Get|Patch) "https?://|^error connecting to |^unexpected EOF$|^gh: (?:.*\()?HTTP 5\d\d\)?$')


class GH:
    """Thin wrapper over `gh api`. Tests replace it with a fake that has the same methods."""

    def _api(self, *args, data=None):
        """One call, repeated when the connection dropped. A POST is not repeated: it may have gone through before
        the drop, and a second one would leave a double comment, issue or re-run (avatar#373)."""
        cmd = ["gh", "api", *args] + (["--input", "-"] if data is not None else [])
        for wait in (*(() if "POST" in args else API_WAITS), None):
            r = subprocess.run(cmd, input=json.dumps(data) if data is not None else None,
                               capture_output=True, text=True)
            if not r.returncode or wait is None or not DROPPED.search(r.stderr):
                break
            time.sleep(wait)
        if r.returncode:
            raise RuntimeError(r.stderr.strip() or f"gh api {' '.join(args)} failed")
        return json.loads(r.stdout) if r.stdout.strip() else None

    def _pages(self, path):
        out, page = [], 1
        while True:
            sep = "&" if "?" in path else "?"
            batch = self._api(f"{path}{sep}per_page=100&page={page}")
            out += batch
            if len(batch) < 100:
                return out
            page += 1

    def repo(self, repo):
        return self._api(f"repos/{repo}")

    def prs_for_commit(self, repo, sha):
        return self._api(f"repos/{repo}/commits/{sha}/pulls")

    def pr(self, repo, n):
        return self._api(f"repos/{repo}/pulls/{n}")

    def pr_files(self, repo, n):
        return [f["filename"] for f in self._pages(f"repos/{repo}/pulls/{n}/files")]

    def commit_files(self, repo, sha):
        return [f["filename"] for f in (self._api(f"repos/{repo}/commits/{sha}").get("files") or [])]

    def issue(self, repo, n):
        return self._api(f"repos/{repo}/issues/{n}")

    def comments(self, repo, n):
        return self._pages(f"repos/{repo}/issues/{n}/comments")

    def comment(self, repo, n, body):
        return self._api("-X", "POST", f"repos/{repo}/issues/{n}/comments", data={"body": body})

    def edit_comment(self, repo, cid, body):
        return self._api("-X", "PATCH", f"repos/{repo}/issues/comments/{cid}", data={"body": body})

    def open_issues(self, repo, label):
        return self._pages(f"repos/{repo}/issues?state=open&labels={label}")

    def ensure_label(self, repo):
        try:
            self._api("-X", "POST", f"repos/{repo}/labels",
                      data={"name": LABEL, "color": LABEL_COLOR, "description": LABEL_DESC})
        except RuntimeError as e:
            try:  # gh says only «Validation Failed (HTTP 422)» for a label that exists, so look it up
                self._api(f"repos/{repo}/labels/{LABEL}")
            except RuntimeError:
                raise e from None

    def create_issue(self, repo, title, body, labels):
        return self._api("-X", "POST", f"repos/{repo}/issues", data={"title": title, "body": body, "labels": labels})

    def close_issue(self, repo, n):
        return self._api("-X", "PATCH", f"repos/{repo}/issues/{n}", data={"state": "closed"})

    def run(self, repo, run_id):
        return self._api(f"repos/{repo}/actions/runs/{run_id}")

    def rerun_failed(self, repo, run_id):
        return self._api("-X", "POST", f"repos/{repo}/actions/runs/{run_id}/rerun-failed-jobs")

    def recent_commits(self, repo, branch, n=20):
        return self._api(f"repos/{repo}/commits?sha={branch}&per_page={n}")

    def prs_from(self, repo, head):
        return self._api(f"repos/{repo}/pulls?state=all&head={head}")

    def create_pr(self, repo, title, body, head, base):
        return self._api("-X", "POST", f"repos/{repo}/pulls", data={"title": title, "body": body,
                                                                    "head": head, "base": base})


def http_status(url, follow=True, timeout=20):
    """HTTP status of a GET, 0 when there is no answer. follow=False keeps a redirect as the answer."""
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    opener = urllib.request.build_opener(*([] if follow else [NoRedirect()]))
    req = urllib.request.Request(url, headers={"User-Agent": "post-merge-check"})
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code
    except Exception:
        return 0


def probe(url, good, follow=True, tries=PROBE_TRIES, wait=PROBE_WAIT, status=http_status, sleep=time.sleep):
    """Status of url, retried while it is not good. Returns the last status."""
    code = 0
    for i in range(tries):
        code = status(url, follow=follow)
        if good(code):
            return code
        if i < tries - 1:
            sleep(wait)
    return code


def hub_up(code):
    return code != 0 and code < 500


HUB_VERSION_PATH = "version"
HUB_BODY_LIMIT = 4096


def http_get(url, headers, timeout=20):
    """(status, body) of a GET without following redirects; (0, b"") when there is no answer.
    Errors are swallowed whole, so no exception text (which could carry request details) is ever shown."""
    class NoRedirect(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k):
            return None
    opener = urllib.request.build_opener(NoRedirect())
    req = urllib.request.Request(url, headers={"User-Agent": "post-merge-check", **headers})
    try:
        with opener.open(req, timeout=timeout) as r:
            return r.status, r.read(HUB_BODY_LIMIT)
    except urllib.error.HTTPError as e:
        return e.code, b""
    except Exception:
        return 0, b""


def hub_token(env):
    """(client_id, client_secret) of the Access service token, or None when either is missing."""
    cid, secret = (env.get("HUB_ACCESS_CLIENT_ID") or "").strip(), (env.get("HUB_ACCESS_CLIENT_SECRET") or "").strip()
    return (cid, secret) if cid and secret else None


def hub_deep(token, url=None, fetch=http_get):
    """One call to /version through the tunnel with the service token. Returns (state, detail), state in
    up | down | rejected. The detail holds only the status and the version string, never the token."""
    base = (url or HUB).rstrip("/") + "/"
    code, body = fetch(base + HUB_VERSION_PATH,
                       {"CF-Access-Client-Id": token[0], "CF-Access-Client-Secret": token[1]})
    if code == 0 or code >= 500:
        return "down", f"HTTP {code or 'no answer'} on /version through the tunnel"
    if code == 200:
        try:
            ver = json.loads(body.decode("utf-8", "replace")).get("version")
        except (ValueError, AttributeError):
            ver = None
        if isinstance(ver, str) and ver:
            return "up", f"hub {ver[:40]} answered /version through the tunnel"
        return "rejected", "HTTP 200 on /version but no hub version in the answer (a Cloudflare page?)"
    if code == 404:
        return "rejected", ("HTTP 404 on /version: Access let the token through; the running hub has no /version yet "
                           "(mcp-hub#55) or did not accept the token")
    return "rejected", f"HTTP {code} on /version: Cloudflare Access did not accept the service token"


def hub_check(env, tries=PROBE_TRIES, wait=PROBE_WAIT, status=http_status, fetch=http_get, sleep=time.sleep):
    """(state, detail) with state up | down | rejected | shallow-up. Retries while the hub is down."""
    token = hub_token(env)
    if not token:
        code = probe(HUB, hub_up, follow=False, tries=tries, wait=wait, status=status, sleep=sleep)
        note = "tunnel not verified (no service token)"
        return ("shallow-up" if hub_up(code) else "down"), f"HTTP {code or 'no answer'}; {note}"
    state, detail = "down", ""
    for i in range(tries):
        state, detail = hub_deep(token, fetch=fetch)
        if state != "down":
            break
        if i < tries - 1:
            sleep(wait)
    return state, detail


def site_paths(changed, read=None):
    """Pages to check after a site merge: the main pages plus each changed page that should exist.
    read(path) returns the file's text in the merged tree, or None if the file is gone."""
    paths = list(SITE_BASE_PATHS)
    for f in changed:
        m = re.fullmatch(r"src/content/(blog|projects)/([^/]+)\.mdx?", f)
        if m and not m.group(2).startswith("_"):
            text = read(f) if read else ""
            if text is None or re.search(r"(?m)^draft:\s*true\s*$", text or ""):
                continue  # deleted or a draft: not published, a 404 is expected
            paths.append(f"/{m.group(1)}/{m.group(2)}/")
            continue
        m = re.fullmatch(r"src/pages/([\w-]+)\.astro", f)
        if m and m.group(1) not in ("404",) and (not read or read(f) is not None):
            paths.append("/" if m.group(1) == "index" else f"/{m.group(1)}/")
    return list(dict.fromkeys(paths))


def is_article_pr(repo, files):
    return repo.endswith("/cxbyte.github.io") and any(
        f.startswith(ARTICLE_DIR) and not f[len(ARTICLE_DIR):].startswith("_") for f in files)


def linked_priority(gh, repo, body):
    """Priority label of the first issue the PR closes; P2 when there is none."""
    for other, n in CLOSES.findall(body or ""):
        try:
            labels = {x["name"] for x in gh.issue(other or repo, int(n)).get("labels", [])}
        except RuntimeError:
            continue
        for p in PRIORITIES:
            if p in labels:
                return p
    return "P2"


def evaluate(kind, conclusion, repo, changed, read=None, status=http_status, sleep=time.sleep, env=None,
             fetch=http_get):
    """List of (name, ok, detail). Each check also says whether a failure would be the merge's fault."""
    checks = []
    # Only a failed or timed-out run can be the merge's fault; cancelled, skipped or neutral runs are not.
    blame = conclusion in MERGE_FAULT
    if kind == "site":
        checks.append(("Pages build and deploy", conclusion == "success", f"workflow: {conclusion}", blame))
        if conclusion == "success":
            for p in site_paths(changed, read):
                code = probe(SITE.rstrip("/") + p, lambda c: c == 200, status=status, sleep=sleep)
                checks.append((f"{p} answers 200", code == 200, f"HTTP {code or 'no answer'}", True))
    else:
        checks.append(("CI on the merge commit", conclusion == "success", f"workflow: {conclusion}", blame))
    if kind == "hub":
        state, detail = hub_check(env or {}, status=status, fetch=fetch, sleep=sleep)
        # A merge does not deploy the hub: the laptop pulls and rebuilds it. So a down hub (or a token that is
        # not accepted) is reported, but it is not a reason to revert this merge.
        name = "hub answers (mcp.cxbyte.com)" if state == "shallow-up" else "hub answers through the tunnel (mcp.cxbyte.com)"
        checks.append((name, state in ("up", "shallow-up"),
                       f"{detail}; the running build updates when the laptop pulls", False))
    return checks


def comment_body(sha, pr, checks, run_url, run_id, attempt):
    ok = all(c[1] for c in checks)
    revert = "no" if ok or not any((not c[1]) and c[3] for c in checks) else "yes"
    head = "✅ Post-merge check passed" if ok else "❌ Post-merge check failed"
    lines = [f"<!-- post-merge-check sha={sha} result={'pass' if ok else 'fail'} revert={revert}"
             f" run={run_id} attempt={attempt} -->",
             f"{head} for merge commit `{sha[:7]}` (#{pr}).", ""]
    lines += [f"- {'✅' if c[1] else '❌'} {c[0]}: {c[2]}" for c in checks]
    lines += ["", f"Run: {run_url}"]
    if not ok and revert == "no":
        lines.append("The failure is not caused by the merge itself, so it is not reverted automatically.")
    elif not ok:
        lines.append("Next: one re-run to rule out a flaky failure, then a revert PR (rules/post-merge.md).")
    return "\n".join(lines), ok, revert


def find_comment(gh, repo, pr, sha):
    for c in gh.comments(repo, pr):
        m = COMMENT_MARK.search(c.get("body") or "")
        if m and sha.startswith(m.group(1)):
            return c, m
    return None, None


def find_failure_issue(gh, repo, sha):
    mark = ISSUE_MARK.format(sha=sha)
    for i in gh.open_issues(repo, LABEL):
        if mark in (i.get("body") or ""):
            return i
    return None


def cmd_report(gh, repo, env, read=None, status=http_status, sleep=time.sleep, out=print, fetch=http_get):
    sha, conclusion, kind = env["SHA"], env.get("CONCLUSION", ""), env.get("KIND", "ci")
    run_id, attempt, run_url = env.get("RUN_ID", "0"), env.get("RUN_ATTEMPT", "1"), env.get("RUN_URL", "")
    prs = [p for p in (gh.prs_for_commit(repo, sha) or []) if p.get("merged_at")]
    pr = prs[0] if prs else None
    if conclusion in SKIPPED:
        # A newer push replaced this run (the Pages deploy queue does that when merges come quickly). The newer
        # run checks a tree that contains this merge, so this one only gets a note, not a failure issue.
        if pr:
            body = (f"<!-- post-merge-check sha={sha} result=skipped revert=no run={run_id} attempt={attempt} -->\n"
                    f"⏭ Post-merge check skipped for merge commit `{sha[:7]}` (#{pr['number']}): the run was "
                    f"{conclusion}; the next run on the branch covers this merge.\n\nRun: {run_url}")
            existing, m = find_comment(gh, repo, pr["number"], sha)
            if not existing:
                gh.comment(repo, pr["number"], body)
            elif m.group(2) == "fail" and m.group(4):
                # A pass or fail already there stays. A cancelled re-run of a failure only moves the marker's
                # attempt on, so `status` does not wait for it forever.
                old_mark = m.group(0)
                new_mark = re.sub(r"attempt=\d+", f"attempt={attempt}", old_mark)
                gh.edit_comment(repo, existing["id"], existing["body"].replace(old_mark, new_mark))
        out(f"skipped {sha[:7]}")
        return OK
    changed = gh.commit_files(repo, sha)
    checks = evaluate(kind, conclusion, repo, changed, read, status, sleep, env=env, fetch=fetch)
    body, ok, revert = comment_body(sha, pr["number"] if pr else "?", checks, run_url, run_id, attempt)
    if pr:
        existing, _ = find_comment(gh, repo, pr["number"], sha)
        if existing:
            gh.edit_comment(repo, existing["id"], body)
        else:
            gh.comment(repo, pr["number"], body)
    issue = find_failure_issue(gh, repo, sha)
    if ok and issue:
        gh.comment(repo, issue["number"], f"A later run passed for `{sha[:7]}`: the failure was flaky or had an "
                                          f"outside cause. No revert needed.\n\nRun: {run_url}")
        gh.close_issue(repo, issue["number"])
    elif not ok and not issue:
        gh.ensure_label(repo)
        prio = linked_priority(gh, repo, pr.get("body") if pr else "")
        failed = "\n".join(f"- {c[0]}: {c[2]}" for c in checks if not c[1])
        text = (f"{ISSUE_MARK.format(sha=sha)}\nThe post-merge check failed after "
                f"{'#' + str(pr['number']) if pr else 'a push'} (merge commit {sha}).\n\n{failed}\n\n"
                f"Logs: {run_url}\n\n"
                + ("Caused by the merge: a Claude thread re-runs once, then reverts it (rules/post-merge.md). "
                   "The revert PR will be linked here." if revert == "yes" else
                   "Not caused by the merge itself: no automatic revert. Check the outside cause.")
                + "\n\nPart of cxbyte/avatar#138.")
        gh.create_issue(repo, f"Post-merge check failed on main: {sha[:7]}"
                              f"{' (#' + str(pr['number']) + ')' if pr else ''}", text, [LABEL, prio])
    out(("pass" if ok else f"fail revert={revert}") + f" {sha[:7]}" + (f" #{pr['number']}" if pr else ""))
    return OK if ok else FAIL


def rerun_pending(gh, repo, m):
    """True while a re-run of the marker's run is going or has not been reported yet."""
    run_id, attempt = m.group(4), int(m.group(5) or 1)
    if m.group(2) != "fail" or not run_id or run_id == "0":
        return False
    run = gh.run(repo, run_id)
    return run.get("status") != "completed" or int(run.get("run_attempt") or 1) > attempt


def cmd_status(gh, repo, n, out=print):
    pr = gh.pr(repo, n)
    sha = pr.get("merge_commit_sha")
    if not pr.get("merged_at") or not sha:
        out("pending (not merged)")
        return PENDING
    c, m = find_comment(gh, repo, n, sha)
    if not c:
        out(f"pending {sha[:7]}")
        return PENDING
    if rerun_pending(gh, repo, m):
        out(f"pending {sha[:7]}: a re-run is going")
        return PENDING
    out(f"{m.group(2)} revert={m.group(3)} {sha[:7]}")
    return FAIL if m.group(2) == "fail" else OK


def is_revert(c):
    msg = c.get("commit", {}).get("message") or ""
    return ("<!-- post-merge-revert" in msg or bool(re.match(r"Revert #\d+: ", msg))
            or bool(re.match(r"Merge pull request #\d+ from [\w.-]+/revert/", msg)))


def pr_is_revert(pr):
    return (bool(re.match(r"Revert #\d+: ", pr.get("title") or "")) or "<!-- post-merge-revert" in (pr.get("body") or "")
            or (pr.get("head") or {}).get("ref", "").startswith("revert/"))


def already_reverted(gh, repo, branch, n, sha, limit=20):
    """A commit on the branch that reverts PR n / merge commit sha, or None."""
    for c in gh.recent_commits(repo, branch, limit) or []:
        msg = c.get("commit", {}).get("message") or ""
        if msg.startswith(f"Revert #{n}: ") or REVERT_MARK.format(sha=sha) in msg:
            return c
    return None


def last_post_merge_revert(gh, repo, branch, sha, n=20):
    """A post-merge revert right before this merge, or merged after it, or None."""
    commits = gh.recent_commits(repo, branch, n) or []
    shas = [c.get("sha", "") for c in commits]
    idx = shas.index(sha) if sha in shas else len(commits)
    for c in commits[:idx] + commits[idx + 1:idx + 2]:
        if is_revert(c):
            return c
    return None


def git(repo_dir, *args):
    r = subprocess.run(["git", "-C", repo_dir, *args], capture_output=True, text=True)
    if r.returncode:
        raise RuntimeError(f"git {' '.join(args)}: {r.stderr.strip()}")
    return r.stdout.strip()


def cmd_revert(gh, repo, n, repo_dir, dry_run=False, git=git, out=print):
    pr = gh.pr(repo, n)
    sha = pr.get("merge_commit_sha")
    if not pr.get("merged_at") or not sha:
        out("not merged")
        return ERROR
    c, m = find_comment(gh, repo, n, sha)
    if not c:
        out(f"pending {sha[:7]}: no post-merge result yet")
        return PENDING
    if m.group(2) != "fail":
        out(f"{m.group(2)} {sha[:7]}: nothing to revert")
        return OK
    if rerun_pending(gh, repo, m):
        out(f"pending {sha[:7]}: a re-run is going")
        return PENDING
    if m.group(3) == "no":
        out(f"needs-andrey {sha[:7]}: the failure is not caused by the merge, no automatic revert")
        return NEEDS_ANDREY
    if is_article_pr(repo, gh.pr_files(repo, n)):
        out(f"needs-andrey #{n}: an article PR; reverting it would unpublish the article")
        return NEEDS_ANDREY
    base = pr["base"]["ref"]
    if pr_is_revert(pr):
        out(f"needs-andrey #{n}: this PR is itself a post-merge revert; never revert a revert")
        return NEEDS_ANDREY
    done = already_reverted(gh, repo, base, n, sha)
    if done:
        out(f"reverted {sha[:7]} by {done['sha'][:7]}: nothing to do; the failure issue is the fix-forward work")
        return OK
    prev = last_post_merge_revert(gh, repo, base, sha)
    if prev:
        out(f"needs-andrey: {prev['sha'][:7]} on {base} is a post-merge revert next to this merge; never two in a row")
        return NEEDS_ANDREY
    run_id, attempt = m.group(4), int(m.group(5) or 1)
    if run_id and run_id != "0" and attempt < 2:
        if dry_run:
            out(f"would re-run failed jobs of run {run_id}")
            return RERUN
        gh.rerun_failed(repo, run_id)
        out(f"rerun started for run {run_id}; run status again when it finishes")
        return RERUN
    branch = f"revert/{sha[:7]}"
    issue = find_failure_issue(gh, repo, sha)
    title = f"Revert #{n}: {pr['title']}"[:250]
    body = (f"{REVERT_MARK.format(sha=sha)}\nReverts #{n} (merge commit {sha}): the post-merge check failed "
            f"twice (the first run and one re-run).\n\n"
            + (f"Refs #{issue['number']}\n\n" if issue else f"Refs #{n}\n\n")
            + "Merged by Claude when CI is green (cxbyte/avatar rules/post-merge.md). Part of cxbyte/avatar#138.")
    if dry_run:
        out(f"would open {branch}: {title}")
        return OK
    owner = repo.split("/")[0]
    existing = gh.prs_from(repo, f"{owner}:{branch}")
    if any(p.get("state") == "open" for p in existing):
        out(f"open #{[p for p in existing if p.get('state') == 'open'][0]['number']} {branch}: a revert PR exists")
        return OK
    if git(repo_dir, "ls-remote", "--heads", "origin", branch):
        if existing:
            out(f"needs-andrey: {branch} is on the remote from closed PR #{existing[0]['number']}; no force push")
            return NEEDS_ANDREY
        new = gh.create_pr(repo, title, body, branch, base)  # an earlier run pushed but did not open the PR
        if issue:
            gh.comment(repo, issue["number"], f"Revert PR: #{new['number']}")
        out(f"opened #{new['number']} {branch}")
        return OK
    # A temporary worktree, so the clone's own checkout (it may be the laptop's) stays as it is.
    tmp = tempfile.mkdtemp(prefix="post-merge-")
    wt = os.path.join(tmp, "wt")
    git(repo_dir, "fetch", "origin", base)
    git(repo_dir, "worktree", "prune")
    git(repo_dir, "worktree", "add", "-B", branch, wt, f"origin/{base}")
    try:
        parents = git(wt, "rev-list", "--parents", "-n", "1", sha).split()[1:]
        git(wt, *(["revert", "--no-edit"] + (["-m", "1"] if len(parents) > 1 else []) + [sha]))
        msg = git(wt, "log", "-1", "--format=%B")
        git(wt, "commit", "--amend", "-m", f"{msg}\n\n{REVERT_MARK.format(sha=sha)} post-merge revert")
        git(wt, "push", "-u", "origin", branch)
    finally:
        for args in (("worktree", "remove", "--force", wt), ("branch", "-D", branch)):
            try:  # cleanup must not hide the real error; the branch is pushed or the revert failed
                git(repo_dir, *args)
            except RuntimeError:
                pass
        shutil.rmtree(tmp, ignore_errors=True)
    new = gh.create_pr(repo, title, body, branch, base)
    if issue:
        gh.comment(repo, issue["number"], f"Revert PR: #{new['number']}")
    out(f"opened #{new['number']} {branch}")
    return OK


def cmd_hub_probe(env, out=print, **kw):
    state, detail = hub_check(env, **kw)
    out(f"{state}: {detail}")
    return {"up": OK, "down": FAIL, "rejected": TOKEN_REJECTED, "shallow-up": SHALLOW_ONLY}[state]


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["report", "status", "revert", "hub-probe"])
    ap.add_argument("repo", nargs="?")
    ap.add_argument("pr", nargs="?", type=int)
    ap.add_argument("--repo-dir", default=".")
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    if a.cmd == "hub-probe":
        return cmd_hub_probe(os.environ)
    if not a.repo:
        ap.error("repo required")
    gh = GH()
    try:
        if a.cmd == "report":
            def read(path):
                try:
                    with open(path, encoding="utf-8") as f:
                        return f.read()
                except OSError:
                    return None
            return cmd_report(gh, a.repo, os.environ, read=read)
        if a.pr is None:
            ap.error("PR number required")
        if a.cmd == "status":
            return cmd_status(gh, a.repo, a.pr)
        return cmd_revert(gh, a.repo, a.pr, a.repo_dir, a.dry_run)
    except (RuntimeError, KeyError) as e:
        print(f"error: {e}", file=sys.stderr)
        return ERROR


if __name__ == "__main__":
    sys.exit(main())
