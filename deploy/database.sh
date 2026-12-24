#!/usr/bin/env bash
# Runs once, when the database is made. The server signs in as a user that owns its own database and nothing
# else. The superuser loses its password, so it is reachable only from inside this container.
set -euo pipefail
psql --set=ON_ERROR_STOP=1 --set=password="$DB_PASSWORD" --username=postgres <<'SQL'
create role mahalli login password :'password';
create database mahalli owner mahalli;
alter role postgres password null;
SQL
