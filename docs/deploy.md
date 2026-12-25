# Deploy

From an empty Linux machine to a running Mahalli, then update, roll back and restore. One machine runs three containers (`compose.yaml`): Caddy for https, the server, and PostgreSQL. CI does all of this on every pull request (`scripts/test-compose.sh`).

## What you need

- A Linux machine with 2 cores, 20 GB of disk, and ports 80 and 443 open to the internet. 2 GB of memory runs it; building needs 4 GB, or build elsewhere (below).
- A domain with an `A` record to the machine. Leave out `AAAA`: Docker's network here is IPv4 only, so every IPv6 caller would look like one address and share one login limit.
- Docker with the compose plugin, 25 or newer: <https://docs.docker.com/engine/install/>. Then `sudo systemctl enable --now docker`.
- Everything below runs as root, because Docker and `/var/backups` need it: `sudo -i` first, once each time you sign in.

## First start

```sh
git clone https://github.com/mhashem/mahalli.git && cd mahalli
cp .env.example .env && chmod 600 .env
```

In `.env` write `DOMAIN`, a `DB_PASSWORD` from `openssl rand -hex 24`, and as `VERSION` what `git rev-parse --short HEAD` prints. Keep a copy of `.env` in a safe place away from this machine. `DB_PASSWORD` counts only when the database is made; to change it later, change it in PostgreSQL too (`alter role mahalli password '...'`).

```sh
docker compose build
docker compose up -d --wait
curl https://your.domain/readyz      # ready
```

The server makes its tables when it starts. Caddy gets the certificate by itself; if it does not, look at `docker compose logs caddy`: the domain does not point here yet, or port 80 is closed.

Make yourself a platform admin, who signs in at `/admin`. It asks for a password twice:

```sh
docker compose exec server /mahalli admin create --name "Your name" --phone "03 123 456"
```

To look around first, fill a demo shop: `docker compose exec server /mahalli demo`. It asks for a password and prints the rest of the sign-in. Do this only on a machine that is for trying: an account cannot be deleted, and the command refuses a database with other accounts unless it gets `--beside-others`.

**To build elsewhere** (same kind of processor), run there `export VERSION=...`, `DOMAIN=- DB_PASSWORD=- docker compose build` and then `docker save mahalli:$VERSION | gzip | ssh machine 'gunzip | docker load'`.

## Backup

```sh
scripts/backup.sh /var/backups/mahalli      # prints the file; keeps 30 days (BACKUP_DAYS)
```

Every night, with `crontab -e` (cron says nothing when a line fails, so look at the folder now and then):

```
15 3 * * * cd /root/mahalli && scripts/backup.sh /var/backups/mahalli >>/var/log/mahalli-backup.log 2>&1
```

A backup on the same disk does not survive the disk. Copy the folder to another place each night, encrypted: the files hold people's names, phones and password hashes. Try a restore every few months.

## Update

```sh
scripts/backup.sh /var/backups/mahalli
git pull
sed -i "s/^VERSION=.*/VERSION=$(git rev-parse --short HEAD)/" .env
docker compose build
docker compose up -d --wait
git diff --quiet ORIG_HEAD -- deploy/Caddyfile || docker compose restart caddy
```

The last line is for `deploy/Caddyfile`: Caddy goes on with the old one until it is restarted, and `up` does not notice the change. The restart takes about a second. The build runs while the old release still works. The change itself takes a few seconds: running requests finish, callers wait in Caddy, and tills go on selling and sync after.

## Roll back

```sh
git checkout <the commit before>
sed -i "s/^VERSION=.*/VERSION=$(git rev-parse --short HEAD)/" .env
docker compose up -d --wait      # its image is still here, so nothing is built
docker compose restart caddy     # only if deploy/Caddyfile is another one now
```

The database stays as the newer release left it. That works for one release back, because a migration must leave the release before it working ([architecture](architecture.md#running)). `git checkout main` before the next update.

Going back over a release that brought new events (the last was #28: lira for debts, expenses and suppliers, debts from before, cash taken out):

- Events of a new kind wait on the tills until the newer release is back. Sales go on.
- A payment in lira that is sent meanwhile is stored as dollars, for good.
- Once the branch has an event of a new kind, taking back anything but the last sale fails on the older server, and that till's sync with it, until the newer release is back. So stay back no longer than needed.
- After the newer release is up again, run `docker compose exec server /mahalli rebuild` once.

`docker image prune -a` deletes the images you could go back to.

## Restore

`scripts/restore.sh` fills an empty database, all or nothing, and refuses one with tables in it.

**A new machine.** Do the first start up to and with `docker compose build`, then:

```sh
docker compose up -d --wait db
scripts/restore.sh mahalli-20260101T031500Z.dump
docker compose up -d --wait
```

**The same machine, with a damaged database.** Put the present one aside, not away:

```sh
docker compose stop server
docker compose exec db psql -U postgres \
  -c 'alter database mahalli rename to mahalli_before' -c 'create database mahalli owner mahalli'
scripts/restore.sh /var/backups/mahalli/mahalli-20260101T031500Z.dump
docker compose start server
```

When all is well: `docker compose exec db psql -U postgres -c 'drop database mahalli_before'`.

Take the latest backup: what happened after it is not in it. Each till notices and sends again what it sold since ([till data](till-data.md)), so sales come back if the till was linked before the backup was made. What people changed in the portal since then is lost: branches, users, passwords, and tills that were linked or cut off. Look at the list of tills of each branch, because one that was cut off after the backup works again.

## Watch

| | |
| --- | --- |
| `https://your.domain/readyz` | 200 when the server reaches its database, 503 when not. Point an uptime monitor here |
| `https://your.domain/healthz` | 200 while the process runs, also without a database |
| `docker compose ps`, `docker compose logs -f server` | One JSON line for each request, with its `id`; the answer carries the same id in `x-request-id`. No names, phones or addresses |
| `/metrics` | Prometheus text, only on `INTERNAL_LISTEN` (inside the container). To collect it, set `INTERNAL_LISTEN: 0.0.0.0:9090` on the server and put Prometheus on the `back` network |

When the database stops, the API answers 503 at once and the server goes on by itself when it is back. There is no need to restart anything.

## Another proxy in front

If something else than our Caddy hands requests to the server, set `TRUSTED_PROXIES` to its exact address and to nothing wider. The login limit counts by the address of the caller, and whoever is in this list is believed about it. With a proxy in front that is not in the list, everyone shares one limit.

## Updating what is underneath

The images in `Dockerfile` and `compose.yaml` are pinned by digest. CI fails when ours has a known fault that has a fix: take the new digest from `docker buildx imagetools inspect <image>:<tag>`. PostgreSQL stays at 16; a new major version cannot read the old files and needs a backup and a restore.
