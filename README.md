# محلّي · Mahalli

A point of sale for small shops that keeps selling with no internet, a portal for the owner of several branches, and an admin for the platform.

| | |
| --- | --- |
| `backend/` | Rust, axum, PostgreSQL |
| `web/` | React: the till `/`, the owner's portal `/owner`, the platform admin `/admin` |
| `design/` | Colours, type, logo, components and every screen |
| `docs/` | [Goals](docs/goals.md), [architecture](docs/architecture.md), [API](docs/api.md), [deploy](docs/deploy.md), [review rules](docs/review.md) |

## Check

```sh
./gate.sh        # format, lint, complexity, layers, tests, build
```

The backend tests need PostgreSQL 16 at `DATABASE_URL`. Its tools (`pg_dump`, `pg_restore`, `psql`) must be of the same version.
