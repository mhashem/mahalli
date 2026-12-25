#!/usr/bin/env bash
# Starts compose.yaml as docs/deploy.md does and checks what only the real thing can show. CI runs it.
# It uses a project and volumes of its own, and removes them.
set -euo pipefail
cd "$(dirname "$0")/.."

export COMPOSE_PROJECT_NAME=mahalli-test DOMAIN=localhost VERSION=test
DB_PASSWORD=$(openssl rand -hex 24)
export DB_PASSWORD
unset DATABASE_URL
password=$(openssl rand -hex 12)
work=$(mktemp -d)

end() {
  code=$?
  if [ $code != 0 ]; then docker compose logs --tail=60 >&2; fi
  docker compose down --volumes --timeout=5 >/dev/null 2>&1
  if [ -f "$work/Caddyfile" ]; then cp "$work/Caddyfile" deploy/Caddyfile; fi
  rm -rf "$work"
  exit $code
}
trap end EXIT

step() { echo "== $*"; }
same() { # what, got, expected
  if [ "$2" != "$3" ]; then echo "$1: got '$2', expected '$3'" >&2; exit 1; fi
}
web() { curl --silent --show-error --max-time 30 --cacert "$work/ca.crt" --cookie "$work/jar" "$@"; }
status() { web --output /dev/null --write-out '%{http_code}' "https://localhost$1" "${@:2}"; }
post() { web --cookie-jar "$work/jar" --json "$2" --header 'X-Mahalli: 1' "https://localhost/api/v1$1" "${@:3}"; }
wait_for() { # status, path
  for _ in $(seq 60); do
    if [ "$(status "$2" 2>/dev/null)" = "$1" ]; then return; fi
    sleep 0.5
  done
  echo "$2 never answered $1" >&2; exit 1
}
sql() { docker compose exec -T db psql --set=ON_ERROR_STOP=1 --username=postgres --tuples-only --no-align "$@"; }
rows() { # of every table of a database. By stdin, because --command does not know \gexec
  sql --dbname="$1" <<<"select format('select %L, count(*), md5(string_agg(t::text, ''|'' order by t::text)) from %I t', tablename, tablename) from pg_tables where schemaname = 'public' order by 1 \gexec"
}
server() { docker compose ps --all --quiet server; }

step "start"
touch "$work/jar"
# On CI's machines Docker now and then finds port 443 "in use" by its own first try; a second try gets it.
for try in 1 2 3; do
  if docker compose up --detach --wait --wait-timeout 120; then break; fi
  [ "$try" != 3 ] || exit 1
  docker compose down --timeout=5
  sleep 5
done
for _ in $(seq 30); do
  docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/ca.crt" >/dev/null 2>&1 && break
  sleep 1
done
wait_for 200 /readyz

step "the image: small, no root, nothing writable"
same "user" "$(docker inspect --format '{{.Config.User}}' "$(server)")" nonroot
same "read-only" "$(docker inspect --format '{{.HostConfig.ReadonlyRootfs}}' "$(server)")" true
size=$(docker image inspect --format '{{.Size}}' mahalli:test)
echo "$((size / 1000000)) MB"
[ "$size" -lt 100000000 ]

step "pages, headers and what stays inside"
for path in / /owner /admin/shops /healthz; do same "$path" "$(status "$path")" 200; done
web https://localhost/ >"$work/page"
grep --quiet 'id="root"' "$work/page"
script=$(grep --only-matching --max-count=1 '/assets/[^"]*\.js' "$work/page")
same "$script" "$(status "$script")" 200
web --head https://localhost/ >"$work/headers"
for header in 'strict-transport-security: max-age=31536000' "script-src 'self';" "frame-ancestors 'none'" 'nosniff'; do
  grep --quiet --ignore-case --fixed-strings "$header" "$work/headers"
done
same "http" "$(curl --silent --output /dev/null --write-out '%{http_code}' http://localhost/)" 308
web https://localhost/metrics >"$work/metrics"
if grep --quiet http_requests "$work/metrics"; then echo "metrics are public" >&2; exit 1; fi
# By name and not 127.0.0.1, so it comes in as the server does.
if docker compose exec -T --env PGPASSWORD="$DB_PASSWORD" db psql --host=db --username=postgres --command='select 1' 2>/dev/null; then
  echo "the superuser can sign in over the network" >&2; exit 1
fi
docker compose exec -T --env PGPASSWORD="$DB_PASSWORD" db psql --host=db --username=mahalli --command='select 1' >/dev/null

step "backup, a lost database, restore"
branch='{"name":"الفرع","area":"صيدا","rate":89500,"openU":5000,"openL":0}'
owner="{\"account\":\"دكان\",\"name\":\"سامي\",\"phone\":\"03 777 123\",\"password\":\"$password\",\"branch\":$branch}"
post /signup "$owner" --fail >/dev/null
same "the same phone again" "$(post /signup "$owner" --output /dev/null --write-out '%{http_code}')" 409
before=$(web --fail https://localhost/api/v1/me https://localhost/api/v1/branches https://localhost/api/v1/users)
file=$(scripts/backup.sh "$work/backups")
docker compose stop server
sql --command='alter database mahalli rename to mahalli_before' --command='create database mahalli owner mahalli'
scripts/restore.sh "$file"
kept=$(rows mahalli_before)
grep --quiet '^accounts|1|' <<<"$kept"
same "rows" "$(rows mahalli)" "$kept"
docker compose start server
wait_for 200 /readyz
same "answers" "$(web --fail https://localhost/api/v1/me https://localhost/api/v1/branches https://localhost/api/v1/users)" "$before"

step "callers wait while the server is replaced"
docker compose logs --no-log-prefix server >"$work/logs" # they go with the container
docker compose up --detach --force-recreate --no-deps server &
replacing=$!
while kill -0 $replacing 2>/dev/null; do same "during the change" "$(status /healthz)" 200; done
wait $replacing
wait_for 200 /readyz

step "a Caddyfile that an update changed holds after a restart of caddy"
cp deploy/Caddyfile "$work/Caddyfile"
sed -i 's/^\treverse_proxy/\theader X-Changed yes\n&/' deploy/Caddyfile # a new file in its place, as git pull makes
docker compose restart caddy
wait_for 200 /readyz
web --head https://localhost/ >"$work/headers"
grep --quiet --ignore-case '^x-changed: yes' "$work/headers"

step "the demo"
if docker compose exec -T server /mahalli demo 2>"$work/demo"; then echo "the demo ran beside a real shop" >&2; exit 1; fi
grep --quiet -- --beside-others "$work/demo"
# A password of its own: further down the demo's phones are among those that are tried with ours.
docker compose exec -T --env MAHALLI_DEMO_PASSWORD="$(openssl rand -hex 12)" server /mahalli demo --beside-others >"$work/demo"
grep --quiet 'Phone: ' "$work/demo"

step "the database stops and comes back"
docker compose stop db
wait_for 503 /readyz
same "health" "$(status /healthz)" 200
same "a call" "$(status /api/v1/me)" 503
docker compose start db
wait_for 200 /readyz
same "a call" "$(status /api/v1/me)" 200

step "a caller cannot choose its address"
for n in $(seq 100 130); do
  login="{\"phone\":\"03 000 $n\",\"password\":\"$password\"}"
  got=$(post /login "$login" --output /dev/null --write-out '%{http_code}' --header "X-Forwarded-For: 198.51.100.$n")
  same "try $n" "$got" "$([ "$n" = 130 ] && echo 429 || echo 401)"
done
address=$(sql --dbname=mahalli --command="select distinct key from login_attempts where key like 'address:%'")
echo "$address"
case $address in *198.51.100.* | *172.30.77.2) echo "the wrong address is counted" >&2; exit 1 ;; esac

step "logs, and a clean stop"
docker compose stop server
same "exit code" "$(docker inspect --format '{{.State.ExitCode}}' "$(server)")" 0
docker compose logs --no-log-prefix server >>"$work/logs"
jq --exit-status --slurp 'length > 50' "$work/logs" >/dev/null
docker compose logs >"$work/all-logs" # PostgreSQL's and Caddy's too
if grep --quiet '777123\|777 123\|سامي' "$work/all-logs"; then echo "someone's data is in the logs" >&2; exit 1; fi

echo "All of it works"
