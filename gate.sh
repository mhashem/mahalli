#!/usr/bin/env bash
# Every gate CI has, in the same order. Usage: ./gate.sh [backend|web|e2e]   (default: backend and web)
set -euo pipefail
cd "$(dirname "$0")"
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
if [ $# -eq 0 ]; then set -- backend web; fi
for g in "$@"; do echo "== $g"; "$g"; done
echo "All gates passed"
