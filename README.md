# محلّي · Mahalli

A point of sale for small shops that keeps selling with no internet, a portal for the owner of several branches, and an admin for the platform.

## Run it

With Docker (25 or newer) and 4 GB of memory for the build:

```sh
scripts/start.sh --demo
```

It builds everything, starts it at <https://localhost> and fills a demo shop: two branches, four people, 36 goods and a month of sales. It prints the phone, the password and the pins to sign in with. The certificate is made on your machine, so the browser asks once whether to go on. Without `--demo` it starts empty and you open your own shop.

| | |
| --- | --- |
| <https://localhost/owner> | The owner's portal. Sign in with what was printed |
| <https://localhost> | The till. Sign in as the owner once to link it to a branch, then pick a name and type its pin |
| <https://localhost/admin> | The platform admin, after `docker compose exec server /mahalli admin create --name "Your name" --phone "03 123 456"` |

`docker compose down` stops it and keeps the data; `docker compose down --volumes` throws the data away too. For a real server with a domain: [deploy](docs/deploy.md).

## Status

| Works | On its way |
| --- | --- |
| The till: selling with no internet, several tills in a branch, sync without losing or doubling a sale | The till's other screens: stock, debts, expenses, closing (#11) |
| The server behind the portal: branches, people, tills, reports, CSV | The portal's screens (#12) |
| Platform admin: accounts, plans, payments, launch offer, audit | WhatsApp (#6) |
| Backup, restore, update | One browser test of a whole day in two shops (#14) |

The [issues](https://github.com/mhashem/mahalli/issues) say what is being worked on.

## What is where

| | |
| --- | --- |
| `backend/` | Rust, axum, PostgreSQL |
| `web/` | React: the till `/`, the owner's portal `/owner`, the platform admin `/admin` |
| `design/` | Colours, type, logo, components and every screen |
| `scripts/` | Start, backup, restore, and the measurements |
| `docs/` | [Goals](docs/goals.md), [architecture](docs/architecture.md), [API](docs/api.md), [deploy](docs/deploy.md), [how fast](docs/performance.md), [security](docs/security.md), [review rules](docs/review.md) |

## Check

```sh
./gate.sh        # format, lint, complexity, layers, tests, build
```

The backend tests need PostgreSQL 16 at `DATABASE_URL`. Its tools (`pg_dump`, `pg_restore`, `psql`) must be of the same version.
