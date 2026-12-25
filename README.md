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
| The till with no internet: selling, invoices, stock, debts, expenses, closing, reports, settings; several tills in a branch, sync without losing or doubling a sale | Taking back a wrong payment (#29); old debts and cash taken out (#28) |
| Owner's portal: branches, people, tills, reports, CSV | |
| WhatsApp: today, yesterday, low stock and a daily summary, tested against a made-up Meta. Off until it has keys ([how](docs/whatsapp.md)) | A try with the real Meta |
| Platform admin: accounts, plans, payments, launch offer, audit | |
| Backup, restore, update | After a restore: events of a lost till, and the order between tills (#21) |
| A browser test of a whole day in two shops; 200 tills at once for 3 minutes ([numbers](docs/performance.md)) | The load test at its full 5 minutes with safe database settings (#14) |

The [issues](https://github.com/mhashem/mahalli/issues) say what is being worked on.

## What is where

| | |
| --- | --- |
| `backend/` | Rust, axum, PostgreSQL |
| `web/` | React: the till `/`, the owner's portal `/owner`, the platform admin `/admin` |
| `design/` | Colours, type, logo, components and every screen |
| `scripts/` | Start, backup, restore, and the measurements |
| `docs/` | [Goals](docs/goals.md), [architecture](docs/architecture.md), [API](docs/api.md), [pictures of the screens](docs/screens.md), [deploy](docs/deploy.md), [how fast](docs/performance.md), [security](docs/security.md), [WhatsApp](docs/whatsapp.md), [how work happens](docs/agents/loop.md), [review rules](docs/review.md) |

## Check

```sh
./gate.sh        # format, lint, complexity, layers, tests, build
./gate.sh e2e    # the browser tests against the real server; `web/e2e/full` is a whole day in two shops
```

The backend tests need PostgreSQL 16 at `DATABASE_URL`. Its tools (`pg_dump`, `pg_restore`, `psql`) must be of the same version.
