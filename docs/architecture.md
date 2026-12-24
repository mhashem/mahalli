# Architecture

One Rust server, one PostgreSQL, one React app with three doors: `/` the till, `/owner` the owner portal, `/admin` the platform admin. The server also serves the built web files, so there is one thing to deploy.

## The main idea: a list of events

Everything that happens at a till is an event (`web/src/domain/events.ts`): `sold`, `refunded`, `stockReceived`, `undone` and so on. Events are never edited or deleted.

- The till writes the event to IndexedDB, then shows the result. The network is not involved.
- A background sync sends new events in order and pulls the ones other devices of the same branch made.
- The server stores an event once, by `(branch_id, id)`, gives it the branch's next `seq`, and in the same transaction updates the tables that reports read.
- State on a till is `fold(server events in seq order, then own unsent events)`.

Why: selling offline, taking things back, several devices, and an audit trail are then the same mechanism.

An item's count is never part of an edit: `itemSaved` changes name and price, `stockCounted`, `stockReceived` and `sold` change the count. So a price edit on one till cannot undo a sale on another.

Taking back (`undone`) removes the named event from the sum. A till may only take back its own last event.

The server adds up the same events in Rust (`domain::state`) and must never differ by a cent. `/fixtures` holds events, money and subscription cases with their answers, and the tests of both sides read them. `histories.json` is made: after a change to an event or to the sum, run `npm run fixtures` in `web`, then make the Rust side agree.

Stock may go below zero when two offline tills sell the last piece. That is true to what happened, so it is shown and never blocks.

## Words

| Word | Means |
| --- | --- |
| account | One shop owner's business: our customer |
| branch | One physical shop of an account, with its own items, customers, drawer and time zone |
| user | `owner` (all branches), `manager` (given branches, portal and till), `cashier` (given branches, till only) |
| device | A till, enrolled to one branch by an owner or manager |
| platform admin | Us. Not a user of any account |

Items belong to a branch, because prices and stock differ. A new branch can start with a copy of another branch's items.

## Backend layers (crates, so a cycle cannot compile)

| Crate | Holds | May use |
| --- | --- | --- |
| `domain` | Money, events, fold, permissions, subscription maths, WhatsApp intents. No IO, no async | nothing of ours |
| `store` | PostgreSQL queries and transactions, one module per area | domain |
| `whatsapp` | Meta signature, message shapes, the `Messenger` trait with a Meta and a fake implementation | domain |
| `api` | axum routes, authentication extractors, request and response types, background jobs | domain, store, whatsapp |
| `server` | Configuration, wiring, shutdown | all |

Handlers are thin: check who asks, call store, map to a response. SQL lives only in `store`.

## Web layers

`domain` (pure) <- `data` (IndexedDB, sync, api client) <- `ui` (design-system components, no data) and `app` hooks <- `till`, `owner`, `admin` (screens). `till`, `owner` and `admin` never import each other and load as separate chunks. `ui` imports nothing of ours. `app` may use `ui`. `main.tsx` is on top: it lists the doors and gives them to the router. `gallery` shows `ui` in development and is not built. Components and their props: `docs/ui.md`.

## Identity

- Owners and managers sign in with phone and password (argon2id). The session is a random 256-bit token in an `HttpOnly; Secure; SameSite=Strict` cookie; only its SHA-256 is stored. State-changing requests also need the header `X-Mahalli: 1`.
- A device has its own random token, sent as `Authorization: Bearer`, stored as SHA-256, scoped to one branch and revocable.
- At the till people pick their name and type a 4-digit PIN. It is checked on the device (PBKDF2-SHA256, 210,000 rounds, per-user salt) so it works offline. It says who is selling; it does not protect data from someone who owns the device, and the server never trusts it for access.
- Platform admins are in their own table with their own cookie.

## Time and money

Times are UTC in the database; days are cut in the branch's time zone (`Asia/Beirut` by default). Money is `bigint` cents and lira.

## Running

`docker compose up` starts Postgres and the server. Configuration is environment variables listed in `.env.example`. `/healthz` says the process is up, `/readyz` that the database answers, `/metrics` is Prometheus text and is only served on the internal port.
