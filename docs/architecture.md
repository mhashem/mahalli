# Architecture

One Rust server, one PostgreSQL, one React app with three doors: `/` the till, `/owner` the owner portal, `/admin` the platform admin. The server also serves the built web files, so there is one thing to deploy.

## The main idea: a list of events

Everything that happens at a till is an event (`web/src/domain/events.ts`): `sold`, `refunded`, `stockReceived`, `undone` and so on. Events are never edited or deleted.

- The till writes the event to IndexedDB, then shows the result. The network is not involved.
- A background sync sends new events in order and pulls the ones other devices of the same branch made.
- The server stores an event once, by `(branch_id, id)`, gives it the branch's next `seq` (kept in the branch row, which stays locked until commit), and in the same transaction updates the tables that reports read.
- The server writes a new branch's first events itself: `branchOpened`, then an `itemSaved` for each copied item. The first till learns them by its first sync.
- State on a till is `fold(server events in seq order, then own unsent events)`.

The tables that reports read are written only by `store::read_tables`, which lets `domain::state` do the adding up:

- New events: the rows they touch are read into a `State`, the events are added, and the rows are written back.
- `undone` of a sale that nothing was built on (no later event for the same sale, no count, delivery, new customer or closing after it): the sale is taken off. After any other undo the whole branch is added up again, about 4 seconds for 330,000 events; only that branch waits.
- `sales.day` and `hour` are in the branch's time zone. `day_sales` and `day_items` hold the sums of the sales that count, so a report reads a few rows a day and never the lines. `sale_lines.amount` is what a line brought after the discount: the lines of a sale add up to its total.
- `mahalli rebuild [branch-id]` makes these tables again from the events, for one branch or all. It changes nothing when all is well. Run it after a change to `domain::state` or to a branch's time zone.
- `store::reports` is what the portal's reports and WhatsApp's answers both ask, so they cannot differ. One report is one snapshot: its parts add up while tills go on selling. How fast it is: `docs/performance.md`.

Why: selling offline, taking things back, several devices, and an audit trail are then the same mechanism.

An item's count is never part of an edit: `itemSaved` changes name and price, `stockCounted`, `stockReceived` and `sold` change the count. So a price edit on one till cannot undo a sale on another.

Taking back (`undone`) removes the named event from the sum. A till may only take back its own last event, and only while it is among the newest 500 of the branch, so that tills can keep the sum of what is older (`docs/till-data.md`).

The server adds up the same events in Rust (`domain::state`) and must never differ by a cent. `/fixtures` holds events, money and subscription cases with their answers, and the tests of both sides read them. `histories.json` is made: after a change to an event or to the sum, run `npm run fixtures` in `web`, then make the Rust side agree.

Stock may go below zero when two offline tills sell the last piece. That is true to what happened, so it is shown and never blocks.

### Money in two currencies

Prices and debts are in dollars. Money that moves is written in the notes that moved, with the rate of that moment, so a later change of rate changes nothing that happened:

- `sold` has always had them. `debtPaid`, `spent` and `supplierPaid` keep `amount` in cents and hold `notes` (`paidU`, `paidL`, `backU`, `backL`, `rate`). An event without `notes` is from an older till: it means what it meant, that `amount` moved in dollars, and counts at the rate that held at its place in the list.
- `amount` is what the notes pay. The rounded lira price pays the whole of what is due (`payOff` and `pay_off`). When a part is given in dollars, the lira that the till shows for the rest (`left`) pay the rest too, for any debt and rate, so nothing is left over; what is given beyond that goes back.
- `debtBefore` is a debt from the shop's paper book: no sale, nothing in the drawer. `cashTaken` is money the owner takes home: the drawer goes down, the profit does not.
- The drawer goes up and down by notes, dollars and lira apart. Screens show what happened with its lira at its own rate, and what is still owed at the rate of today. The `moves` of a customer and of a supplier keep the notes of each payment; the server's tables do not, no report reads them.

### A new kind of event

- **An older till** leaves out of its sum what it does not know, and keeps it in its log as it came. When the till is updated, `STATE_VERSION` drops its checkpoint and the whole log is added up again, the event with it. A till that pulls an event with new fields ignores them.
- **An older server** refuses a kind it does not know, with `shape: unknown variant`. A till keeps such an event in its outbox, with its `undone`, and sends it with every sync until the server knows it. What an older server does with new fields of a kind it knows: it takes the event and drops them, for good. One server runs at a time and tills get their app from it, so both only happen after going back a release (`docs/deploy.md`).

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
| `whatsapp` | Meta signature, message shapes, the `Messenger` trait with a Meta and a fake implementation, the `Assistant` trait | domain |
| `api` | axum routes, authentication extractors, request and response types, background jobs | domain, store, whatsapp |
| `server` | Configuration, wiring, shutdown | all |

Handlers are thin: check who asks, call store, map to a response. SQL lives only in `store`.

- A handler's first arguments say who may call it: `SignedIn`, `Owner`, `Platform` (an admin), `Device`. Routes are added through `Routes`, which keeps a list; `tests/api/route_table.rs` fails until a new route is in its table, with another account's ids.
- A store function that touches an account's data takes an `Actor`, made only from a session or from the phone of a WhatsApp message that Meta signed, and gets the account from it. A branch id from a request goes through `branches::check_access`.
- Only `store::platform` reads across accounts, for platform admins. It never reads `events` or a table made from them.
- A change and its audit row are one transaction. Rules live in the schema where they can; `store::Error` turns a broken constraint into its meaning.
- "Now" comes from `AppState.clock`, so tests move time by hand.
- Migrations are named `<issue><nn>_<what>.sql` (`0201_accounts.sql` is the first of #2), so branches written side by side do not take the same number.

## Web layers

`domain` (pure) <- `data` (IndexedDB, sync, api client) <- `ui` (design-system components, no data) and `app` hooks <- `till`, `owner`, `admin` (screens). `till`, `owner` and `admin` never import each other and load as separate chunks. `ui` imports nothing of ours. `app` may use `ui`. `main.tsx` is on top: it lists the doors and gives them to the router. `gallery` shows `ui` in development and is not built. Components and their props: `docs/ui.md`. How a till's screen is added: `docs/till-screens.md`.

## Identity

- Owners and managers sign in with phone and password (argon2id). The session is a random 256-bit token in an `HttpOnly; Secure; SameSite=Strict` cookie; only its SHA-256 is stored. It lasts 30 days. State-changing requests also need the header `X-Mahalli: 1`.
- A device has its own random token, sent as `Authorization: Bearer`, stored as SHA-256, scoped to one branch and revocable.
- At the till people pick their name and type a 4-digit PIN. It is checked on the device (PBKDF2-SHA256, 210,000 rounds, per-user salt) so it works offline. It says who is selling; it does not protect data from someone who owns the device, and the server never trusts it for access.
- Platform admins and their sessions are in their own tables, with their own cookie (`mahalli_admin`).

## Time and money

Times are UTC in the database; days are cut in the branch's time zone (`Asia/Beirut` by default). Money is `bigint` cents and lira.

## Running

`mahalli admin create --name <name> --phone <phone>` makes a platform admin. It asks for the password, or takes it from `MAHALLI_ADMIN_PASSWORD`.

`mahalli demo` fills a demo account through the same API that tills and the portal call (`server/src/demo`). It takes its password like `admin create`, from `MAHALLI_DEMO_PASSWORD`.

`docker compose up` starts Caddy (https), the server and PostgreSQL; [deploy](deploy.md) tells the rest. Configuration is environment variables listed in `.env.example`; a wrong one stops the server with its name. `/healthz` says the process is up, `/readyz` that the database answers. `/metrics` is Prometheus text and is only served on the internal port; any crate adds a number with the `metrics` macros.

- **Start.** The server listens at once, waits for the database as long as it takes, runs the migrations and is then ready.
- **Migrations and going back.** The release before must still work on the changed database, because a roll back does not undo migrations. So add in one release and remove in a later one.
- **Database away.** The API answers 503 `unavailable` at once, and works again by itself.
- **Database busy.** A call that gets no connection within 2 seconds answers the same 503. Our connections turn PostgreSQL's JIT off: compiling took longer than our queries run.
- **Limits.** A body has at most 2 MB, a call 20 seconds; PostgreSQL ends a statement after 20 seconds too. An answer that is streamed may take longer to send, but each statement may not.
- **Stop.** SIGTERM: no new requests, running ones finish, then jobs, for at most 25 seconds.
- **Background jobs.** `api` has a function that does one short round; `server` runs it with one `jobs.every(...)` line in `run.rs`. Rounds never overlap, and a stop waits for the one that runs.
- **WhatsApp.** Off without its keys: no webhook, no jobs. The webhook writes to `whatsapp_inbox`; jobs answer into `whatsapp_outbox` and send from there. Any number of servers may run them: a row is set aside for a minute (`for update skip locked`), and no transaction is open while Meta is called. All of it has 4 database connections of its own, so it never takes one from a till. What people wrote and what we answered is emptied when done, and rows go after 30 days.
- **Whose request.** Only the proxies in `TRUSTED_PROXIES` are believed about `X-Forwarded-For`. `server` (`caller.rs`) settles it before `api` sees the request.
- **Logs** hold the route, never the path, query, address or body.
