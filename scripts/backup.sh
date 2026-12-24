#!/usr/bin/env bash
# Writes the whole database to one file and prints its name.
#   scripts/backup.sh [folder]        (default: backups)
# Reads the database of compose.yaml, or the one at DATABASE_URL when that is set.
# Files older than BACKUP_DAYS (30) are deleted, but only after the new one is complete.
set -euo pipefail
folder=${1:-backups}
days=${BACKUP_DAYS:-30}

dump() {
  if [ -n "${DATABASE_URL:-}" ]; then
    pg_dump --format=custom --dbname="$DATABASE_URL"
  else
    docker compose --project-directory "$(dirname "$0")/.." exec -T db \
      pg_dump --format=custom --username=postgres --dbname=mahalli
  fi
}

umask 077 # it holds people's names, phones and password hashes
mkdir -p "$folder"
file="$folder/mahalli-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.part"' EXIT
dump >"$file.part"
mv "$file.part" "$file"
find "$folder" -maxdepth 1 -name 'mahalli-*.dump' -mtime "+$days" -delete
echo "$file"
