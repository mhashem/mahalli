#!/usr/bin/env bash
# Many tills that sync at once with the release build, and how fast it answers. docs/performance.md has its output.
#   scripts/load/run.sh [seconds] [tills] [milliseconds between the syncs of a till]      (default: 300 200 1000)
# 0 milliseconds: each till asks again as soon as it has its answer.
# It needs psql, Node 22 and a DATABASE_URL that may create databases. It works in a database of its own and drops it.
set -euo pipefail
cd "$(dirname "$0")/../.."
from=${DATABASE_URL:-postgres://mahalli:mahalli@localhost:5432/mahalli}
name=mahalli_load_$$
port=${PORT:-4187}
work=$(mktemp -d)
server=

end() {
  code=$?
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  if [ $code != 0 ] && [ -f "$work/log" ]; then tail -5 "$work/log" >&2; fi
  psql "$from" -qc "drop database if exists $name with (force)"
  rm -rf "$work"
  exit $code
}
trap end EXIT

(cd backend && cargo build --release --locked --quiet -p mahalli-server)
cp "${CARGO_TARGET_DIR:-backend/target}/release/mahalli" "$work/mahalli" # another build may replace it meanwhile
psql "$from" -qc "create database $name"
DATABASE_URL="${from%/*}/$name" RUST_LOG=warn TRUSTED_PROXIES=127.0.0.1 LISTEN=127.0.0.1:$port INTERNAL_LISTEN=127.0.0.1:$((port + 1000)) \
  "$work/mahalli" >"$work/log" 2>&1 &
server=$!

grep -m1 'model name' /proc/cpuinfo | sed 's/.*: //'
echo "$(nproc) cores, PostgreSQL $(psql "$from" -Atc 'show server_version'), load before: $(cut -d' ' -f1-3 /proc/loadavg)"
node scripts/load/load.mjs --url "http://127.0.0.1:$port" --server "$server" --database "$name" \
  --seconds "${1:-300}" --tills "${2:-200}" --every "${3:-1000}" | tee "$work/result"
echo "load after: $(cut -d' ' -f1-3 /proc/loadavg)"

# Every sale that was sent is there, once.
sent=$(sed -n 's/^Sales sent: //p' "$work/result")
kept=$(psql "${from%/*}/$name" -Atc 'select count(*) from sales')
echo "Sales in the database: $kept"
[ "$sent" = "$kept" ]
