#!/usr/bin/env bash
# Article PR checklist (cxbyte/cxbyte.github.io#41).
# 1. Skips PRs that touch no post or case study (#81) (only templates, or files that are neither).
# 2. Adds the checklist to the PR description when its marker is missing.
# 3. Fails while a "- [ ]" box after the marker is unticked.
# What CI checks by itself (npm run check:posts, check:code for the code examples) is listed in the checklist text.
# Env: GH_TOKEN, BASE_REF, PR_NUMBER. Needs the full history (checkout fetch-depth: 0).
set -euo pipefail

marker='<!-- article-checklist -->'
template='.github/PULL_REQUEST_TEMPLATE/article.md'
base="origin/${BASE_REF:?BASE_REF is not set}"

posts=$(git diff --name-only "$base"...HEAD -- 'src/content/blog/' 'src/content/case-studies/' | grep -Ev '/_[^/]*(/|$)' || true)
if [[ -z "$posts" ]]; then
  echo "No post is touched (only the template or non-post files): nothing to check."
  exit 0
fi
echo "Posts and case studies in this PR:"; echo "$posts"

body=$(gh pr view "${PR_NUMBER:?}" --json body -q .body)
if ! grep -qF "$marker" <<<"$body"; then
  checklist=$(sed -n "/$marker/,\$p" "$template")
  gh pr edit "$PR_NUMBER" --body "${body}"$'\n\n'"${checklist}"
  body=$(gh pr view "$PR_NUMBER" --json body -q .body)
  echo "Added the article checklist to the PR description."
fi

open=$(sed -n "/$marker/,\$p" <<<"$body" | grep -cE '^[[:space:]]*- \[ \]' || true)
if [[ "$open" -gt 0 ]]; then
  echo "::error::$open item(s) of the article checklist are not ticked. Check each one, then tick it in the PR description."
  exit 1
fi
echo "Every item of the article checklist is ticked."
