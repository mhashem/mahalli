#!/usr/bin/env bash
# Runs scripts/start.sh --demo as the README says and signs in with what it prints. For CI: it writes and removes .env,
# so it refuses where there is one already. It uses a project and volumes of its own, and removes them.
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -f .env ]; then echo "there is an .env here: this is for a clean checkout" >&2; exit 1; fi

export COMPOSE_PROJECT_NAME=mahalli-start-test # never the volumes of a real shop
work=$(mktemp -d)
end() {
  code=$?
  if [ $code != 0 ]; then docker compose logs --tail=60 >&2; fi
  docker compose down --volumes --timeout=5 >/dev/null 2>&1
  rm -rf "$work" .env
  exit $code
}
trap end EXIT

scripts/start.sh --demo >"$work/said"
password=$(sed -n 's/^The password: //p' "$work/said")
phone=$(grep -oE '03 [0-9]{3} [0-9]{3}' "$work/said" | head -1)
[ -n "$password" ] && [ -n "$phone" ] || { echo "start.sh did not say how to sign in" >&2; exit 1; }

docker compose cp caddy:/data/caddy/pki/authorities/local/root.crt "$work/ca.crt" >/dev/null
web() { curl --silent --show-error --fail --max-time 30 --cacert "$work/ca.crt" "$@"; }
web https://localhost/ | grep -q 'id="root"'
web --json "{\"phone\":\"$phone\",\"password\":\"$password\"}" --header 'X-Mahalli: 1' https://localhost/api/v1/login | grep -q '"branches"'
echo "start.sh works, and what it prints signs in"
