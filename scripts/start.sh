#!/usr/bin/env bash
# Builds and starts everything on this machine, at https://localhost. For a real server: docs/deploy.md.
#   scripts/start.sh [--demo]      --demo also fills a demo shop and prints how to sign in
set -euo pipefail
cd "$(dirname "$0")/.."

if [ ! -f .env ]; then
  # A password is made once: PostgreSQL keeps the one that its database began with.
  (umask 077 && printf 'DOMAIN=localhost\nDB_PASSWORD=%s\nVERSION=local\n' "$(openssl rand -hex 24)" >.env)
fi
docker compose up --build --detach --wait
if [ "${1:-}" = --demo ]; then
  password=$(openssl rand -hex 8)
  docker compose exec -T --env MAHALLI_DEMO_PASSWORD="$password" server /mahalli demo
  echo "The password: $password"
fi
echo "It runs at https://$(sed -n 's/^DOMAIN=//p' .env)"
