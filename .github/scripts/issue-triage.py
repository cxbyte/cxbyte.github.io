# source: cxbyte/avatar .github/scripts/issue-triage.py e5e56bc6ae1bc3b4e7d099f8b3e6e740eb7bc78b
#!/usr/bin/env python3
"""Auto-triage of a new issue (cxbyte/avatar#207). Rules: rules/triage.md in cxbyte/avatar.

  run <owner/repo> <N> [--rules FILE] [--dry-run]     one new or reopened issue (the workflow on `issues`)
  sweep <owner/repo> [--rules FILE] [--dry-run]       every open non-epic issue without a P label (avatar#127,
                                                      daily schedule; design decisions/designs/avatar-130-task-readiness.md)

Both write unless --dry-run is given (the workflow is the only caller; a dry run prints the plan as JSON).
`sweep` differs from `run` in one rule: an issue labelled `needs-andrey` gets P3 («waits on Andrey»), so no open
issue stays without a P while auto-pickup still skips it.

Gives the issue a P label (never changes one that is set), links it to an epic (one comment, plus the sub-issues
API in the same repo) unless it already has a parent or names its epic in the body, and flags a likely duplicate (label `possible-duplicate` and the candidates in the comment).
Writes at most one comment per issue, found again by its hidden marker and edited in place. Never closes anything.
Epics get nothing; in `run`, issues labelled `needs-andrey` get no P change (in `sweep` they get P3).

The source lives in cxbyte/avatar; other repos carry a copy (.github/shared-files.yaml there). Change it there first.
Each repo has its own rules: rules/triage.yaml in avatar, .github/triage.yaml (--rules) in the others (avatar#208).
Exit codes: 0 done (or nothing to do), 2 error.
"""
import argparse
import json
import os
import re
import subprocess
import sys

OK, ERROR = 0, 2
PRIORITIES = ("P1", "P2", "P3")
MARK = "<!-- auto-triage -->"
DUP_LABEL, DUP_COLOR, DUP_DESC = "possible-duplicate", "CFD3D7", "auto-triage: looks like an open issue (avatar#207)"
DUP_THRESHOLD = 0.7
EPIC_MATCH = 0.5
STOP = set("a an and the of for to in on with by from at is be as or not no new it its this that when into "
           "one per via vs".split())
HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_RULES = os.path.normpath(os.path.join(HERE, "..", "..", "rules", "triage.yaml"))


class GH:
    """Thin wrapper over `gh api`. Tests replace it with a fake that has the same methods."""

    def _api(self, *args, data=None):
        r = subprocess.run(["gh", "api", *args], input=json.dumps(data) if data is not None else None,
                           capture_output=True, text=True)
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

    def issue(self, repo, n):
        return self._api(f"repos/{repo}/issues/{n}")

    def open_issues(self, repo):
        return [i for i in self._pages(f"repos/{repo}/issues?state=open") if "pull_request" not in i]

    def comments(self, repo, n):
        return self._pages(f"repos/{repo}/issues/{n}/comments")

    def comment(self, repo, n, body):
        return self._api("-X", "POST", f"repos/{repo}/issues/{n}/comments", "--input", "-", data={"body": body})

    def edit_comment(self, repo, cid, body):
        return self._api("-X", "PATCH", f"repos/{repo}/issues/comments/{cid}", "--input", "-", data={"body": body})

    def add_labels(self, repo, n, labels):
        return self._api("-X", "POST", f"repos/{repo}/issues/{n}/labels", "--input", "-", data={"labels": labels})

    def ensure_label(self, repo, name, color, desc):
        try:
            self._api(f"repos/{repo}/labels/{name}")
        except RuntimeError:
            self._api("-X", "POST", f"repos/{repo}/labels", "--input", "-",
                      data={"name": name, "color": color, "description": desc})

    def remove_label(self, repo, n, name):
        return self._api("-X", "DELETE", f"repos/{repo}/issues/{n}/labels/{name}")

    def add_sub_issue(self, repo, epic, issue_id):
        return self._api("-X", "POST", f"repos/{repo}/issues/{epic}/sub_issues", "--input", "-",
                         data={"sub_issue_id": issue_id})


def labels_of(issue):
    return {(x["name"] if isinstance(x, dict) else x) for x in issue.get("labels", [])}


def words(text):
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if w not in STOP and len(w) > 1}


def similarity(a, b):
    wa, wb = words(a), words(b)
    if not wa or not wb:
        return 0.0
    return len(wa & wb) / len(wa | wb)


def area(title):
    """The "Area" of a backlog-style title "Area: what it does", or None."""
    m = re.match(r"\s*([^:]{2,40}):", title or "")
    return m.group(1).strip() if m else None


def by_insider(issue):
    """True when the author belongs to the repo. In a public repo anyone can open an issue."""
    return (issue.get("author_association") in ("OWNER", "MEMBER", "COLLABORATOR")
            or (issue.get("user") or {}).get("type") == "Bot")


# Bounded repeats: without them a long body of "epic.epic.…" took minutes (avatar#208).
EPIC_IN_BODY = re.compile(r"(?i)\bepic\b(?!-)[^\n#/]{0,40}?"
                          r"(?:https://github\.com/([\w.-]{1,40}/[\w.-]{1,100})/issues/(\d+)|([\w./-]{0,140})#(\d+))")


def known_epic(issue, repo, epics=None):
    """(number, reason) of the epic the issue already has: its parent issue in this repo, else the first
    "epic #M" in its body that is an open epic of this repo (`epics`). None when it has neither."""
    m = re.search(r"/repos/([^/]+/[^/]+)/issues/(\d+)$", issue.get("parent_issue_url") or "")
    if m:
        if m.group(1).lower() == repo.lower():
            return int(m.group(2)), "already its parent issue"
        return None, f"already a sub-issue of {m.group(1)}#{m.group(2)}"
    for url_repo, url_n, ref, ref_n in EPIC_IN_BODY.findall(issue.get("body") or ""):
        other, n = (url_repo, url_n) if url_n else (ref, ref_n)
        n = int(n)
        if not other or other.lower() == repo.lower():
            if epics is None or n in epics:
                return n, "named in the issue body"
            continue  # "epic ... #45" where #45 is not an open epic: not an epic reference
        if "/" not in other:
            other = f"{repo.split('/')[0]}/{other}"
        if other.lower() == repo.lower():
            if epics is None or n in epics:
                return n, "named in the issue body"
            continue
        if other.split("/")[0].lower() != repo.split("/")[0].lower():
            return None, "the body names an issue of another repo"  # not repeated: it could be any text
        return None, f"the body names {other}#{n}"
    return None


def matches(rule, issue):
    title = (issue.get("title") or "").lower()
    if "author" in rule and (issue.get("user") or {}).get("login") != rule["author"]:
        return False
    if "label" in rule and rule["label"] not in labels_of(issue):
        return False
    if "title_prefix" in rule and not title.startswith(str(rule["title_prefix"]).lower()):
        return False
    if "title_words" in rule and not all(str(w).lower() in title for w in rule["title_words"]):
        return False
    return any(k in rule for k in ("author", "label", "title_prefix", "title_words"))


def find_duplicates(issue, open_issues, threshold=DUP_THRESHOLD):
    """Open non-epic issues whose title looks like this one's, best first: [(number, title, score)]."""
    out = []
    for o in open_issues:
        if o["number"] == issue["number"] or "epic" in labels_of(o) or "pull_request" in o:
            continue
        score = similarity(issue.get("title"), o.get("title"))
        if score >= threshold:
            out.append((o["number"], o.get("title", ""), round(score, 2)))
    return sorted(out, key=lambda x: -x[2])[:3]


def guess_epic(issue, open_issues):
    """An open epic whose title matches the issue's "Area:" prefix, or None."""
    a = area(issue.get("title"))
    if not a:
        return None
    best = None
    for o in open_issues:
        if "epic" not in labels_of(o) or o["number"] == issue["number"]:
            continue
        name = re.sub(r"(?i)^\s*epic:\s*", "", o.get("title", ""))
        score = similarity(a, name)
        if score >= EPIC_MATCH and (best is None or score > best[1]):
            best = (o["number"], score)
    return best[0] if best else None


def decide(issue, open_issues, repo_rules, repo="", sweep=False):
    """The plan for one issue: {priority, priority_reason, epic, epic_reason, duplicates, skip}."""
    labels = labels_of(issue)
    plan = {"priority": None, "priority_reason": None, "epic": None, "epic_reason": None, "epic_known": False,
            "duplicates": [], "skip": None}
    if "epic" in labels:
        plan["skip"] = "an epic"
        return plan
    rules = (repo_rules or {}).get("rules") or []
    hit_p = next((r for r in rules if "priority" in r and matches(r, issue)), None)
    epics = {o["number"] for o in open_issues if "epic" in labels_of(o)}
    # A rule may outlive its epic: one that points to a closed epic sets none.
    hit_e = next((r for r in rules if "epic" in r and matches(r, issue) and int(r["epic"]) in epics), None)
    has_p = labels & set(PRIORITIES)
    if has_p:
        plan["priority_reason"] = f"kept {sorted(has_p)[0]} (already set)"
    elif "needs-andrey" in labels and sweep:
        plan["priority"] = "P3"
        plan["priority_reason"] = "P3: waits on Andrey (label needs-andrey; auto-pickup skips it)"
    elif "needs-andrey" in labels:
        plan["priority_reason"] = "no P set: the issue waits on Andrey"
    elif hit_p:
        plan["priority"] = hit_p["priority"]
        plan["priority_reason"] = f"{hit_p['priority']}: {describe(hit_p)}"
    else:
        p = (repo_rules or {}).get("default_priority", "P2")
        plan["priority"] = p
        plan["priority_reason"] = f"{p}: repo default (no rule matched)"
    insider = by_insider(issue)
    # A stranger's body is not read at all; a parent issue somebody set counts for everyone.
    known = known_epic(issue, repo, epics) if insider or issue.get("parent_issue_url") else None
    if known:
        plan["epic"], plan["epic_reason"] = known
        plan["epic_known"] = plan["epic"] is not None  # a parent in another repo: no epic here, none added
    elif "idea" in labels:
        # Intake picks the epic an idea serves, or none on purpose (rules/idea-intake.md, avatar#160).
        plan["epic_reason"] = "an idea: its epic is chosen at intake"
    elif not insider:
        plan["epic_reason"] = "opened from outside the repo, so none is set"
    elif hit_e:
        plan["epic"] = int(hit_e["epic"])
        plan["epic_reason"] = describe(hit_e)
    else:
        e = guess_epic(issue, open_issues)
        if e:
            plan["epic"] = e
            plan["epic_reason"] = f"the title's area «{safe(area(issue.get('title')))}» matches the epic's title"
    plan["duplicates"] = find_duplicates(issue, open_issues)
    return plan


def safe(text):
    """Text from an issue, made harmless in a comment: no @-mentions, no markup."""
    return re.sub(r"[@<>`*_\[\]]", "", text or "")


def describe(rule):
    parts = []
    if "author" in rule:
        parts.append(f"author {rule['author']}")
    if "label" in rule:
        parts.append(f"label `{rule['label']}`")
    if "title_prefix" in rule:
        parts.append(f"title starts with «{rule['title_prefix']}»")
    if "title_words" in rule:
        parts.append("title has " + ", ".join(f"«{w}»" for w in rule["title_words"]))
    return "rule: " + " and ".join(parts)


def is_ours(comment):
    """The marker alone is not enough: anyone can paste it into a comment, and ours would then replace theirs."""
    return MARK in (comment.get("body") or "") and (comment.get("user") or {}).get("type") == "Bot"


def comment_body(plan):
    lines = [MARK, "Auto-triage (rules/triage.md in cxbyte/avatar):", ""]
    if plan["priority_reason"]:
        lines.append(f"- Priority: {plan['priority_reason']}")
    if plan["epic"]:
        lines.append(f"- Part of epic #{plan['epic']} ({plan['epic_reason']})")
    elif plan["epic_reason"]:
        lines.append(f"- Epic: {plan['epic_reason']}")
    else:
        lines.append("- Epic: none found")
    if plan["duplicates"]:
        cand = ", ".join(f"#{n}" for n, _, _ in plan["duplicates"])
        lines.append(f"- Possible duplicate of {cand}. Nothing is closed; a person or the weekly cleanup decides.")
    lines += ["", "Change anything here by hand; a re-run never changes a P label that is set."]
    return "\n".join(lines)


def adds_anything(plan, issue):
    """False when the issue already carries everything: a P label, its epic named in the body, no duplicate.
    Issues that Claude threads file come like that, and need no comment."""
    if plan["priority"] or plan["duplicates"]:
        return True
    return bool(plan["epic"]) and not plan["epic_known"]


def load_rules(path, repo):
    import yaml
    with open(path, encoding="utf-8") as f:
        data = yaml.safe_load(f) or {}
    return data.get(repo) or {}


def cmd_run(gh, repo, n, repo_rules, dry_run=False, out=print):
    issue = gh.issue(repo, n)
    if "pull_request" in issue or issue.get("state") != "open":
        out(f"skip #{n}: not an open issue")
        return OK
    return apply(gh, repo, issue, gh.open_issues(repo), repo_rules, dry_run, out)


def cmd_sweep(gh, repo, repo_rules, dry_run=False, out=print):
    """Runs the triage on every open non-epic issue without a P label; one failure does not stop the rest."""
    open_issues = gh.open_issues(repo)
    todo = [i for i in open_issues if "pull_request" not in i and not labels_of(i) & ({"epic"} | set(PRIORITIES))]
    failed = 0
    for issue in sorted(todo, key=lambda i: i["number"]):
        try:
            apply(gh, repo, issue, open_issues, repo_rules, dry_run, out, sweep=True)
        except Exception as e:  # noqa: BLE001 - one bad issue must not stop the sweep
            failed += 1
            out(f"#{issue['number']}: error: {e}")
    out(f"sweep {repo}: {len(todo)} without a P label, {failed} failed")
    return ERROR if failed else OK


def apply(gh, repo, issue, open_issues, repo_rules, dry_run=False, out=print, sweep=False):
    n = issue["number"]
    plan = decide(issue, open_issues, repo_rules, repo, sweep=sweep)
    if plan["skip"]:
        out(f"skip #{n}: {plan['skip']}")
        return OK
    if dry_run:
        out(json.dumps(plan, ensure_ascii=False))
        return OK
    add = []
    if plan["priority"]:
        add.append(plan["priority"])
    if plan["duplicates"]:
        gh.ensure_label(repo, DUP_LABEL, DUP_COLOR, DUP_DESC)
        add.append(DUP_LABEL)
    if add:
        gh.add_labels(repo, n, add)
    existing = next((c for c in gh.comments(repo, n) if is_ours(c)), None)
    if not plan["duplicates"] and DUP_LABEL in labels_of(issue) and existing and "Possible duplicate" in existing["body"]:
        gh.remove_label(repo, n, DUP_LABEL)  # our own flag; its candidates were closed or retitled since
    if plan["epic"] and not plan["epic_known"] and issue.get("id"):
        try:
            gh.add_sub_issue(repo, plan["epic"], issue["id"])
        except RuntimeError:
            pass  # already a sub-issue, or the API is not available: the comment still links the epic
    body = comment_body(plan)
    if existing is None and not adds_anything(plan, issue):
        out(f"#{n}: already triaged (P set, epic named in the body, no duplicate)")
        return OK
    if existing is None:
        gh.comment(repo, n, body)
    elif existing["body"] != body:
        gh.edit_comment(repo, existing["id"], body)
    out(f"#{n}: " + "; ".join(x for x in (plan["priority_reason"], f"epic #{plan['epic']}" if plan["epic"] else None,
                                          "possible duplicate" if plan["duplicates"] else None) if x))
    return OK


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["run", "sweep"])
    ap.add_argument("repo")
    ap.add_argument("n", type=int, nargs="?")
    ap.add_argument("--rules", default=DEFAULT_RULES)
    ap.add_argument("--dry-run", action="store_true")
    a = ap.parse_args(argv)
    if (a.cmd == "run") != (a.n is not None):
        ap.error("run takes an issue number; sweep takes none")
    try:
        if a.cmd == "sweep":
            return cmd_sweep(GH(), a.repo, load_rules(a.rules, a.repo), a.dry_run)
        return cmd_run(GH(), a.repo, a.n, load_rules(a.rules, a.repo), a.dry_run)
    except (RuntimeError, KeyError, OSError) as e:
        print(f"error: {e}", file=sys.stderr)
        return ERROR


if __name__ == "__main__":
    sys.exit(main())
