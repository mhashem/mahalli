#!/usr/bin/env bash
# Fills an empty database from a file that backup.sh made: all of it, or nothing.
#   scripts/restore.sh FILE
# Writes to the database of compose.yaml, or to the one at DATABASE_URL when that is set.
# It never writes over data. docs/deploy.md tells how to put the present database aside first.
set -euo pipefail
file=${1:?usage: scripts/restore.sh FILE}

compose() { docker compose --project-directory "$(dirname "$0")/.." "$@"; }
# The tools must be of the same major version as the server; in the container they are.
if [ -n "${DATABASE_URL:-}" ]; then
  ask() { psql --no-psqlrc --tuples-only --no-align --dbname="$DATABASE_URL" --command="$1"; }
  fill() { pg_restore "$@" --dbname="$DATABASE_URL"; }
else
  ask() { compose exec -T db psql --no-psqlrc --tuples-only --no-align --username=postgres --dbname=mahalli --command="$1"; }
  # The tables must belong to the user that the server signs in as.
  fill() { compose exec -T db pg_restore "$@" --username=postgres --dbname=mahalli --role=mahalli; }
fi

tables=$(ask "select count(*) from pg_tables where schemaname = 'public'")
if [ "$tables" != 0 ]; then
  echo "The database is not empty ($tables tables). Nothing was changed." >&2
  exit 1
fi
fill --single-transaction --exit-on-error --no-owner --no-privileges <"$file"
echo "Restored $(ask 'select count(*) from accounts') accounts from $file"
