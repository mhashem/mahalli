#!/usr/bin/env bash
# Every gate CI has, in the same order. Usage: ./gate.sh [files|backend|web|e2e]   (default: files, backend and web)
set -euo pipefail
cd "$(dirname "$0")"
# What slips in with `git add -A`: a download, a build. Git keeps it for ever, even when a later commit removes it.
files() {
  local since=HEAD big
  if git rev-parse --verify --quiet origin/main >/dev/null; then since=origin/main..HEAD; fi
  big=$({ git ls-files -s | awk '{print $2}'; git rev-list --objects "$since" | awk '{print $1}'; } | sort -u |
    git cat-file --batch-check='%(objecttype) %(objectsize) %(objectname)' | awk '$1 == "blob" && $2 > 2097152 {print $2, $3}')
  if [ -n "$big" ]; then printf 'over 2 MB in git (bytes, blob; `git log --find-object=<blob>` says where):\n%s\n' "$big" >&2; return 1; fi
}
backend() {
  cd backend
  cargo fmt --all --check
  cargo clippy --workspace --all-targets --locked -- -D warnings
  : "${DATABASE_URL:=postgres://mahalli:mahalli@localhost:5432/mahalli}"; export DATABASE_URL
  cargo test --workspace --locked
  cd ..
}
web() {
  cd web
  npm run --silent format:check
  npm run --silent lint
  npm run --silent test
  npm run --silent build
  cd ..
}
# Needs what `web` built, and PostgreSQL and cargo for the tests against the real server.
e2e() { (cd web && npm run --silent e2e); }
if [ $# -eq 0 ]; then set -- files backend web; fi
for g in "$@"; do echo "== $g"; "$g"; done
echo "All gates passed"
