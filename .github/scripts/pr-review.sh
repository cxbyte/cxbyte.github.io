#!/usr/bin/env bash
# Key-free review of a pull request (cxbyte/cxbyte.github.io#24, after cxbyte/avatar#113).
# Runs in GitHub Actions on pull_request.
# Fails on: no linked issue (Dependabot PRs skipped), a secret in added lines. Warns on: a large diff.
# The "code without tests" warning of the other repos is left out: this is a content site.
# Env: BASE_REF (base branch), PR_BODY, PR_AUTHOR. Needs the full history (checkout fetch-depth: 0).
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
    echo "::error::An added line looks like a secret (pattern: $p). Keep secrets out of the repo."
    fail=1
  fi
done

# 3. Size of the change (package-lock.json is left out: lock files are long and generated).
changed=$(git diff --numstat "$base"...HEAD -- . ':(exclude)package-lock.json' | awk '{a+=$1; d+=$2} END {print a+d+0}')
if (( changed > 1500 )); then
  echo "::warning::Large PR: $changed changed lines. Consider splitting it."
fi

echo "Changed lines: $changed"
exit $fail
