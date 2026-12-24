# source: cxbyte/avatar .github/scripts/pr-review.sh 35ca02fc161e1a42dd4b6dfe13045d3f2ba13922
#!/usr/bin/env bash
# Key-free review of a pull request (cxbyte/avatar#113). Runs in GitHub Actions on pull_request.
# Fails on: no linked issue, a secret in added lines. Warns on: a large diff, code changed without tests, a changed
# .gitleaks.toml or an added gitleaks:allow line (avatar#168), an added # nosec line in Python (avatar#153), or changed
# review rules with no exam score (avatar#400).
# Env: BASE_REF (base branch), PR_BODY, PR_AUTHOR. Needs the full history (checkout fetch-depth: 0).
# Env, for what a repo needs differently (avatar#406); unset, both checks run in full:
#   PR_REVIEW_SIZE_EXCLUDE   files left out of the size count, split by spaces or newlines, e.g. "package-lock.json"
#   PR_REVIEW_TESTS_WARNING  "skip" leaves out the warning on code changed without tests
set -euo pipefail

base="origin/${BASE_REF:?BASE_REF is not set}"
fail=0

# 1. Linked issue. Dependabot PRs have none and are skipped.
if [[ "${PR_AUTHOR:-}" != "dependabot[bot]" ]]; then
  if ! grep -Eiq '(close[sd]?|fix(e[sd])?|resolve[sd]?|refs?|part of)[[:space:]]*:?[[:space:]]+([A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+)?#[0-9]+' <<<"${PR_BODY:-}"; then
    echo "::error::The PR description links no issue. Add 'Closes #N' (or 'Refs owner/repo#N')."
    fail=1
  fi
fi

# 2. Secrets in added lines (the review script itself is skipped: it holds the patterns).
added=$(git diff --unified=0 "$base"...HEAD -- . ':(exclude).github/scripts/pr-review.sh' | grep -E '^\+[^+]' || true)
patterns=(
  '-----BEGIN [A-Z ]*PRIVATE KEY-----'
  'AKIA[0-9A-Z]{16}'
  'gh[pousr]_[A-Za-z0-9]{36,}'
  'github_pat_[A-Za-z0-9_]{40,}'
  'xox[baprs]-[A-Za-z0-9-]{10,}'
  'sk-ant-[A-Za-z0-9_-]{20,}'
  'sk-[A-Za-z0-9]{40,}'
  'AIza[0-9A-Za-z_-]{35}'
  '[0-9]{8,10}:AA[0-9A-Za-z_-]{33}'
)
for p in "${patterns[@]}"; do
  if grep -Eq -- "$p" <<<"$added"; then
    echo "::error::An added line looks like a secret (pattern: $p). Keep secrets in Keychain or ~/.config, never in the repo."
    fail=1
  fi
done

# 3. Size of the change.
size_paths=(:/)
while IFS= read -r p; do
  if [[ -n "$p" ]]; then size_paths+=(":(top,exclude)$p"); fi
done < <(tr -s '[:space:]' '\n' <<<"${PR_REVIEW_SIZE_EXCLUDE:-}")
changed=$(git diff --numstat "$base"...HEAD -- "${size_paths[@]}" | awk '{a+=$1; d+=$2} END {print a+d+0}')
if (( changed > 1500 )); then
  echo "::warning::Large PR: $changed changed lines. Consider splitting it."
fi

# 4. Code without tests (Go and shell).
files=$(git diff --name-only "$base"...HEAD)
code=$(grep -E '\.go$|\.sh$' <<<"$files" | grep -Ev '_test\.go$|/tests?/' || true)
tests=$(grep -E '_test\.go$|/tests?/|/contract/' <<<"$files" || true)
if [[ "${PR_REVIEW_TESTS_WARNING:-}" != "skip" && -n "$code" && -z "$tests" ]]; then
  echo "::warning::Code changed but no test file changed:"
  echo "$code"
fi

# 5. Secret-scan settings (avatar#168): Claude merges its own PRs, so a change that can hide a secret is named.
# Docs (*.md) that only talk about the marker are skipped.
if grep -qxF '.gitleaks.toml' <<<"$files"; then
  echo "::warning::.gitleaks.toml changed: check that the allowlist hides no real secret (rules/security-ci.md)."
fi
allow=$(git diff --unified=0 "$base"...HEAD -- . ':(exclude).github/scripts/pr-review.sh' \
  ':(exclude).github/scripts/tests/' ':(exclude)*.md' | grep -E '^\+([^+].*)?gitleaks:allow' || true)
if [[ -n "$allow" ]]; then
  echo "::warning::An added line has gitleaks:allow: check that it marks a fake value, with the reason on the line."
fi
nosec=$(git diff --unified=0 "$base"...HEAD -- '*.py' ':(exclude).github/scripts/tests/' \
  | grep -E '^\+([^+].*)?#[[:space:]]*nosec' || true)
if [[ -n "$nosec" ]]; then
  echo "::warning::An added line silences bandit with # nosec: check that it names the test (B<id>) and that a comment says why (rules/security-ci.md)."
fi

# 6. Rules of the review subagent (avatar#400): their change names its exam score. Only where the exam is.
review_task() { git show "$1:skills/project-task-flow/SKILL.md" 2>/dev/null | awk '/^## /{on=/^## 5\./} on' || true; }
if [[ -f .github/review-exam/key.yaml ]]; then
  if grep -qxF 'REVIEW.md' <<<"$files" || [[ "$(review_task "$(git merge-base "$base" HEAD)")" != "$(review_task HEAD)" ]]; then
    if ! grep -Eiq '^[[:space:]>*_-]*review exam:[*_[:space:]]*[^*_[:space:]]' <<<"${PR_BODY:-}"; then
      echo "::warning::The review subagent's rules changed (REVIEW.md or section 5 of project-task-flow), but the PR text has no 'Review exam:' line with the score before and after (rules/review-exam.md)."
    fi
  fi
fi

echo "Changed lines: $changed"
exit $fail
