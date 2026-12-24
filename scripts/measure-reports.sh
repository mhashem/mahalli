#!/usr/bin/env bash
# How long reports take for an account with a year of sales. docs/performance.md has its output.
#   scripts/measure-reports.sh [sales a day in each of 3 branches]     (default: 306, which makes 1,000,000 lines)
# It needs psql, curl and jq, and a DATABASE_URL that may create databases and load auto_explain (a superuser).
# It works in a database of its own and drops it.
set -euo pipefail
cd "$(dirname "$0")/.."
sales=${1:-306}
from=${DATABASE_URL:-postgres://mahalli:mahalli@localhost:5432/mahalli}
name=mahalli_measure_$$
port=${PORT:-4177}
export DATABASE_URL="${from%/*}/$name"
api="http://127.0.0.1:$port/api/v1"
work=$(mktemp -d)
server=

end() {
  code=$?
  if [ -n "$server" ]; then kill "$server" 2>/dev/null || true; wait "$server" 2>/dev/null || true; fi
  psql "$from" -qc "drop database if exists $name with (force)"
  rm -rf "$work"
  exit $code
}
trap end EXIT

start() { # DATABASE_URL, RUST_LOG
  DATABASE_URL=$1 RUST_LOG=$2 LISTEN=127.0.0.1:$port INTERNAL_LISTEN=127.0.0.1:$((port + 1000)) \
    "$work/mahalli" >"$work/log" 2>&1 &
  server=$!
  for _ in $(seq 100); do
    # 401: it is there, its database too, and we did not sign in
    if [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 1 "$api/me")" = 401 ]; then return; fi
    sleep 0.1
  done
  tail -5 "$work/log" >&2
  return 1
}
stop() { kill "$server"; wait "$server" || true; server=; }
sql() { psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -At "$@"; }
get() { curl -sS --fail -H "cookie: $cookie" "$@"; }
post() { get -H 'x-mahalli: 1' --json "$2" "$api$1" "${@:3}"; }

# Each URL on standard input 20 times over, in one connection. Prints the median, p95 and the slowest, in ms.
measure() { # what
  local urls n
  urls=$(cat)
  for _ in $(seq 20); do echo "$urls"; done | sed "s|.*|url = \"$api&\"\noutput = /dev/null|" >"$work/urls"
  get --write-out '%{time_total}\n' --config "$work/urls" | sort -n >"$work/times"
  n=$(wc -l <"$work/times")
  at() { awk -v n="$(((n * $1 + 99) / 100))" 'NR == n { printf "%.1f", $1 * 1000 }' "$work/times"; }
  printf '| %s | %s | %s | %s | %s |\n' "$1" "$n" "$(at 50)" "$(at 95)" "$(at 100)"
}
# How often the large tables were read from end to end, of all the times they were read. Only for a stopped server:
# PostgreSQL adds up what a connection did when it closes.
whole() {
  sleep 1
  sql -c "select string_agg(format('%s %s of %s', relname, seq_scan, seq_scan + idx_scan), ', ' order by relname)
    from pg_stat_user_tables where relname in ('events', 'sales', 'sale_lines', 'day_sales', 'day_items')"
}

(cd backend && cargo build --release --locked --quiet -p mahalli-server)
cp "${CARGO_TARGET_DIR:-backend/target}/release/mahalli" "$work/mahalli" # another build may replace it meanwhile
psql "$from" -qc "create database $name"
start "$DATABASE_URL" info
cookie=
branch='"area": "", "rate": 89500, "openU": 0, "openL": 0'
password=$(head -c 12 /dev/urandom | base64)
cookie=$(post /signup "{\"account\": \"measure\", \"name\": \"owner\", \"phone\": \"03 000 001\", \"password\": \"$password\",
  \"branch\": {\"name\": \"one\", $branch}}" -o /dev/null -D - | tr -d '\r' | sed -n 's/^set-cookie: \([^;]*\).*/\1/ip')
for n in two three; do post /branches "{\"name\": \"$n\", $branch}" >/dev/null; done
stop

echo "Seeding a year of $sales sales a day in 3 branches"
psql "$DATABASE_URL" -q -v account="$(sql -c 'select id from accounts')" -v days=365 -v sales="$sales" -v items=500 -f scripts/seed.sql
time "$work/mahalli" rebuild >/dev/null
sql -qc 'vacuum analyze'

start "$DATABASE_URL" warn
one=$(get "$api/me" | jq -r '.branches[0].id')
day() { date -u -d "$1" +%F; }
months() { for back in $(seq 0 11); do echo "$1?from=$(day "-$((back * 30 + 29)) days")&to=$(day "-$((back * 30)) days")$2"; done; }
long="from=$(day '-399 days')&to=$(day today)"
days() { for back in $(seq 0 11); do echo "$1?from=$(day "-$back days")&to=$(day "-$back days")"; done; }
echo
grep -m1 'model name' /proc/cpuinfo | sed 's/.*: //'
echo "$(nproc) cores, PostgreSQL $(sql -c 'show server_version'), shared_buffers $(sql -c 'show shared_buffers')"
echo "$(sql -c 'select count(*) from sale_lines') sale lines in $(sql -c 'select count(*) from sales') sales, $(sql -c \
  "select pg_size_pretty(pg_database_size(current_database()))")"
echo
sql -c 'select pg_stat_reset()' >/dev/null
echo '| Request | Times | Median ms | p95 ms | Slowest ms |'
echo '| --- | --- | --- | --- | --- |'
months /reports/summary "" | measure 'Summary, a month, 3 branches'
months /reports/summary "&branch=$one" | measure 'Summary, a month, 1 branch'
stop
month=$(whole)
start "$DATABASE_URL" warn
days /reports/summary | measure 'Summary, a day, 3 branches'
for _ in $(seq 12); do echo "/reports/summary?$long"; done | measure 'Summary, 400 days, 3 branches'
months /reports/invoices "" | measure 'Invoices, first 50 of a month'
at=$(($(date +%s) * 1000 - 200 * 86400000))
for _ in $(seq 12); do echo "/reports/invoices?$long&cursor=$at.$one.1"; done | measure 'Invoices, 50 from the middle of 400 days'
for _ in $(seq 12); do echo /reports/attention; done | measure 'Attention, 3 branches'
echo
resident() { awk '/VmHWM/ { print int($2 / 1024) }' "/proc/$server/status"; }
used=$(resident)
get -o "$work/file" -w 'The file of all invoices: %{size_download} bytes in %{time_total} s' "$api/reports/invoices.csv?$long"
echo ", $(wc -l <"$work/file") rows. The server used at most $used MB before it and $(resident) MB after."
stop
echo
echo "Read from end to end for the months: $month"
echo "Read from end to end for all of this: $(whole)"

echo
echo 'Plans of a month in 3 branches:'
explain='options[session_preload_libraries]=auto_explain&options[auto_explain.log_min_duration]=0'
explain+='&options[auto_explain.log_analyze]=on&options[auto_explain.log_timing]=off&options[client_min_messages]=log'
start "$DATABASE_URL?$explain" 'off,sqlx::postgres::notice=trace'
get -o /dev/null "$api/reports/summary?from=$(day '-29 days')&to=$(day today)"
stop
jq -r '.fields.message | select(test("from (day_sales|day_items|expenses)")) | gsub("ANY \\(.\\{[^}]*\\}.::uuid\\[\\]\\)"; "ANY ($1)")' \
  "$work/log" | grep -v '^Query Parameters' >"$work/plans"
cat "$work/plans"
# Fails when there is no plan to look at, and when one reads a table from end to end.
grep -q 'Index Scan on day_sales_pkey' "$work/plans"
! grep 'Seq Scan' "$work/plans"
