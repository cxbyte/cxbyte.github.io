# source: cxbyte/avatar .github/scripts/gitleaks.sh 7498c7eef3abd91b2e59f3c3ce16067ad3aff500
#!/usr/bin/env bash
# Secret scan with gitleaks (cxbyte/avatar#151). Same script in every cxbyte repo: see cxbyte/avatar
# rules/security-ci.md.
# Usage: gitleaks.sh pr|push|full|selftest
#   pr        commits of the pull request (needs BASE_REF and a checkout with fetch-depth: 0)
#   push      commits of a push (needs BEFORE and AFTER shas; a new branch falls back to the last commit)
#   full      the whole history
#   selftest  proves the config still catches a fake token in a throwaway repo, at the root and at paths like
#             the repo's own (.github/scripts/, routines/, rules/, server/), so a too-broad path allowlist fails
# Env, for what a repo needs differently (avatar#406):
#   GITLEAKS_SELFTEST_PATHS  more files for the selftest to plant a token in, split by spaces or newlines, relative to
#                            the repo root, e.g. "go/internal/selftest-leak.go docs/selftest-leak.md"; unset: none
# Installs a pinned gitleaks release, checked against the sha256 pinned below (avatar#168). No secrets needed.
# Findings are printed redacted. Exit 1 when gitleaks finds something (or the selftest misses a planted token);
# exit 2 on a bad mode or setting; exit 3 when the selftest's gitleaks run itself failed (a broken .gitleaks.toml, a
# bad binary).
set -euo pipefail

# The sha256 of each release tarball is pinned in install(), copied from gitleaks_8.21.2_checksums.txt
# (avatar#168): a changed or replaced tarball fails the install. Raise VERSION and the three sums together.
VERSION="8.21.2"
mode="${1:?usage: gitleaks.sh pr|push|full|selftest}"
repo_root="$(pwd)"
config="$repo_root/.gitleaks.toml"
bin_dir="${RUNNER_TEMP:-/tmp}/gitleaks-$VERSION"

install() {
  if [[ -x "$bin_dir/gitleaks" ]]; then return; fi
  mkdir -p "$bin_dir"
  local base="https://github.com/gitleaks/gitleaks/releases/download/v$VERSION"
  local os arch tarball want
  case "$(uname -s)-$(uname -m)" in
    Linux-x86_64) os=linux; arch=x64; want=5bc41815076e6ed6ef8fbecc9d9b75bcae31f39029ceb55da08086315316e3ba ;;
    Darwin-arm64) os=darwin; arch=arm64; want=cad3de5dc9a4d5447d967a70a4d49499c557f04db028274cc324f9ff983f6502 ;;
    Darwin-x86_64) os=darwin; arch=x64; want=5b42c6e4b1fd693eaeb2b5b7faa5f17a1434299d4deb2de63d4b2efd7c753128 ;;
    *) echo "gitleaks.sh: no pinned release for $(uname -s)-$(uname -m)" >&2; exit 1 ;;
  esac
  tarball="gitleaks_${VERSION}_${os}_${arch}.tar.gz"
  curl -sSfL --retry 3 -o "$bin_dir/$tarball" "$base/$tarball"
  if command -v sha256sum >/dev/null 2>&1; then
    (cd "$bin_dir" && echo "$want  $tarball" | sha256sum -c -)
  else
    (cd "$bin_dir" && echo "$want  $tarball" | shasum -a 256 -c -)
  fi
  tar -xzf "$bin_dir/$tarball" -C "$bin_dir" gitleaks
}

scan() {  # scan <dir> [log-opts]
  local dir="$1" opts="${2:-}"
  local args=(git "$dir" --config "$config" --redact --no-banner --exit-code 1)
  if [[ -n "$opts" ]]; then args+=(--log-opts "$opts"); fi
  "$bin_dir/gitleaks" "${args[@]}"
}

install
case "$mode" in
  pr)
    scan "$repo_root" "origin/${BASE_REF:?BASE_REF is not set}..HEAD"
    ;;
  push)
    if [[ -z "${BEFORE:-}" || "${BEFORE}" =~ ^0+$ ]]; then
      scan "$repo_root" "-1 ${AFTER:?AFTER is not set}"
    else
      scan "$repo_root" "${BEFORE}..${AFTER:?AFTER is not set}"
    fi
    ;;
  full)
    scan "$repo_root"
    ;;
  selftest)
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp" "$tmp.json" "$tmp.err"' EXIT
    git -C "$tmp" init -q
    # The fake token is built here so that no token-shaped string sits in the repo. It is planted at the root and
    # at paths like the repo's own, so an allowlist that hides a whole repo folder fails too (avatar#168).
    planted=(selftest-leak.txt .github/scripts/selftest-leak.py routines/selftest-leak.yaml rules/selftest-leak.md
      server/selftest-leak.sh)
    while IFS= read -r f; do
      [[ -n "$f" ]] || continue
      if [[ "/$f/" == *//* || "/$f/" == */./* || "/$f/" == */../* || "/$f/" == */.git/* ]]; then
        echo "gitleaks.sh: GITLEAKS_SELFTEST_PATHS needs files inside the repo, got: $f" >&2
        exit 2
      fi
      planted+=("$f")
    done < <(tr -s '[:space:]' '\n' <<<"${GITLEAKS_SELFTEST_PATHS:-}")
    for f in "${planted[@]}"; do
      mkdir -p "$tmp/$(dirname "$f")"
      printf 'token = "%s%s"\n' "gh""p_" "$(openssl rand -hex 18)" >"$tmp/$f"
    done
    git -C "$tmp" add -A
    git -C "$tmp" -c user.name=selftest -c user.email=selftest@example.invalid commit -qm "fake leak"
    report="$tmp.json"
    # Leaks exit 7 here, so exit 1 can only mean that gitleaks itself failed (gitleaks also exits 1 on a bad config).
    set +e
    "$bin_dir/gitleaks" git "$tmp" --config "$config" --redact --no-banner --exit-code 7 \
      --report-format json --report-path "$report" >/dev/null 2>"$tmp.err"
    code=$?
    set -e
    if [[ $code -ne 0 && $code -ne 7 ]]; then
      echo "::error::gitleaks selftest: gitleaks failed (exit $code), not a catch; check .gitleaks.toml"
      sed 's/^/  /' "$tmp.err" >&2
      exit 3
    fi
    missed="$(python3 - "$report" "${planted[@]}" <<'PY'
import json, sys
found = {f.get("File") for f in json.load(open(sys.argv[1])) if f.get("RuleID") == "github-pat"}
print(" ".join(p for p in sys.argv[2:] if p not in found))
PY
)"
    if [[ -n "$missed" ]]; then
      echo "::error::gitleaks selftest: a fake GitHub token was not caught in: $missed;" \
        "check the allowlist in .gitleaks.toml"
      exit 1
    fi
    echo "gitleaks selftest: fake token caught at ${#planted[@]} paths"
    ;;
  *)
    echo "unknown mode: $mode" >&2
    exit 2
    ;;
esac
