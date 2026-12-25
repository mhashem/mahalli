# API

JSON over HTTPS under `/api/v1`. Times are Unix milliseconds, money is integer cents or lira, ids are UUIDs except `itemId`, `customerId` and `saleId`, which tills make. Errors are `{"error":{"code":"...","message":"..."}}`; `message` is Lebanese Arabic and safe to show. Codes: `bad_request` 400, `unauthorized` 401, `forbidden` 403 (the caller's own account, but not allowed), `not_found` 404 (also for anything of another account), `conflict` and `log_changed` 409, `too_large` 413 (bodies over 2 MB), `too_many` 429 with `Retry-After`, `internal` 500, `unavailable` 503 with `Retry-After` (the database is away or has no room for the call, or the call took over 20 seconds and may or may not have happened: try again). A method that a path does not have answers `not_found`. Lists that grow without end (those with `cursor` below) page with `?cursor=&limit=` and return `{"items":[],"next":null}`; the others are plain arrays.

Auth column: **none**, **user** (session cookie), **device** (bearer), **admin** (platform cookie). `O` owner only, `M` owner or a manager of that branch. Every route but GET also needs the header `X-Mahalli: 1`, or answers `forbidden`; only device routes do without it.

## Accounts and people

| Method and path | Auth | Body -> answer |
| --- | --- | --- |
| POST /signup | none | `{account, name, phone, password, branch:{name, area, rate, openU, openL}}` -> 201 `Me` + cookie. Starts the trial. A phone in use: `conflict` |
| POST /login | none | `{phone, password}` -> `Me` + cookie. Unknown phone, wrong password, user turned off and cashier: the same `unauthorized`. Right password of a stopped account: `forbidden` |
| POST /logout | user | -> 204, the session and its cookie end |
| GET /me | user | -> `Me = {user:{id,name,role}, account:{id,name}, branches:[Branch], subscription:{status, until}}`, only branches the user may see. `status` is `trial`, `active` or `late`; for `late`, `until` is when it ran out |
| POST /me/password | user | `{current, next}` -> 204, ends other sessions. Wrong `current`: `forbidden`, counted like a failed login |
| GET /branches | user | -> `[Branch = {id,name,area,active,timezone,devices,lastSeenAt}]` |
| POST /branches | user O | `{name, area, rate, openU, openL, copyItemsFrom?}` -> 201 `Branch`. `copyItemsFrom` is another branch of the account; items come without their counts |
| PATCH /branches/{id} | user O | `{name?, area?, active?}` -> `Branch` |
| GET /users | user O | -> `[User = {id,name,role,phone?,active,branchIds,hasPin}]` |
| POST /users | user O | `{name, role, phone?, password?, pin?, branchIds}` -> 201 `User`. Manager needs phone and password; cashier needs pin and has no password; owner is like manager, and its `branchIds` stay empty because it reaches every branch |
| PATCH /users/{id} | user O | any of those plus `active` -> `User`. The last active owner cannot be turned off or demoted: `conflict`. `branchIds` replaces the list. Turning off, becoming a cashier or a new password ends the user's sessions. One's own password is changed only by `/me/password` |
| GET /branches/{id}/devices | user M | -> `[Device = {id,name,number,lastSeenAt,pending,version,revoked}]` |
| POST /branches/{id}/devices | user M | `{name}` -> 201 `{device, token}`. The token is shown once |
| DELETE /devices/{id} | user M | -> 204, the token stops at once |
| GET /device | device | -> `{id, name, number, branchId}`: the till that asks. A new till has nothing but its token, from the QR `<PUBLIC_URL>/#enroll=<token>` |

Pins and passwords never come back. Phones are stored as E.164 (`+961...`) and are unique across the platform. A name or area is at most 80 characters, a password 8 to 128, a pin 4 digits (Arabic digits are fine).

Login limit, over 15 minutes: 5 failures for a phone, then `too_many` even with the right password; 30 for an address, because phone networks put many people behind one (an IPv6 /64 is one address). Signing in clears the failures of the phone. Sign-ups are counted apart: 30 for an address in 15 minutes, refused ones too, then `too_many`.

## Till sync

| Method and path | Auth | Body -> answer |
| --- | --- | --- |
| POST /sync | device | `{events:[ShopEvent], after:seq, afterMark, pending, version}` -> `{accepted:[id], rejected:[{id, reason}], retry:[id], events:[{seq, mark, event}], more, people:[TillUser], branch:{name}, subscription:{status}}` |

- At most 500 events up per call, and down 1000 or about 4 MB, whichever comes first; `more` says to call again.
- While another call or a rebuild holds the branch for more than 2 seconds the answer is `too_many`: nothing is stored, and the till tries again.
- An event id seen before counts as accepted and changes nothing. A rejected event is one the server can never take (bad shape, unknown type, amounts that do not add up); the till keeps it aside and goes on.
- `retry` names events refused only for now, because their `at` is too far ahead of the server's clock. They stay in the till's queue, count as `pending` and are sent again with every sync; what comes after them is not held up. What belongs to an event in `retry` waits with it, and is in `retry` too: an `undone` of it, and an event that names its sale, customer or item (a refund, a payment, a count, an edit, a sale of the item or on the customer's name). A till keeps these back itself when they would go in a later call than what they belong to, because the server only sees one call.
- What the server refuses, from one event alone (`domain::check`, and `web/src/domain/limits.ts` with the same `fixtures/limits.json`). The till must keep to the same limits when people type, because a refused sale never reaches the reports:
  - amounts are whole numbers from 0 to 100,000,000 cents or 1,000,000,000,000 lira; a rate is a whole number from 1 to 10,000,000; a count is 0 to 1,000,000, and 1 or more on a sale's line; an invoice number is 1 to 9,999,999,999: the till's number times 1,000,000 plus the till's own counter, which starts at 1001, so tills that do not see each other never give the same. People see `2-1003` (`invoiceLabel` and `invoice_label`, with the same `fixtures/invoices.json`); one under 1,000,000 is shown as it is;
  - names and kinds have at most 200 characters, ids 1 to 64, barcodes at most 64, and none holds a zero character; an event's `id`, `by` and `eventId` are UUIDs;
  - a sale has 1 to 500 lines, its total is the lines less the discount (a half cent goes up), cash covers it and the change is exact, a card or a debt has no cash, and a debt has a customer;
  - the `notes` of a payment or an expense pay its `amount`: all of what was due (after the dollars, the lira price of the rest to the nearest thousand is enough), with the exact change counted from that price, or a part, worth `amount` to the nearest cent, without change. The `amount` of a `debtBefore` is what `owedU` and `owedL` are worth;
  - `at` is at most 1 day ahead of the server; an event beyond that goes in `retry`, not in `rejected`. However old is fine: a till can be offline for long.
- `by` is not checked against the account's users: after a backup is put back the server may not know someone yet, and a sale is never refused for that. Reports must look the name up within the branch's own account.
- An event whose `id` cannot be read is in `rejected` with `id` null.
- `reason` is a short English text for logs, such as `total: not the lines less the discount`. It is not for the cashier. One that begins with `shape: unknown variant` means that this server is older than the till: the till keeps the event and sends it again ([architecture](architecture.md#a-new-kind-of-event)).
- `events` holds everything after `after`, the caller's own included.
- `mark` is a random value (a UUID) that the server gives each row at the moment it stores it; a row that is stored again gets a new one. `afterMark` is the mark the till got with the event at `after`, null at 0. When the server's row at `after` has another mark, or there is none, its log is not the one the till pulled: it was put back from a backup. It then stores nothing and answers 409 with the code `log_changed`. The till pulls the whole log again from 0, then sends again every event of its own that the new log lacks, in their order. So events can come a second time long after they were accepted, also from a device other than the one that first sent them, when a till was enrolled again.
- An `undone` is accepted when its event was made by the same device, or by a device of the same branch that is now revoked: a till that was enrolled again may take back what it did before. Otherwise it is rejected, and so is one whose event is not there, and any for a `branchOpened`.
- `pending` is how many events still wait on the till after the ones in this call. `version` is the app's version, a string.
- `seq` starts at 1, only grows within a branch, and an event becomes visible to a pull only when every event with a smaller `seq` is: a till never asks again for what lies before its `after`, except after `log_changed`.
- `TillUser = {id, name, role, pinSalt, pinHash}` for the active users of the branch that have a pin. Salt (16 bytes) and hash (32) are lower-case hex. The hash is PBKDF2-HMAC-SHA256 with 210,000 rounds of the pin's ASCII digits. To check an implementation: pin `1234` with salt `000102030405060708090a0b0c0d0e0f` gives `942eed8586f04aa8cc4b14537eb02bb601b671749b6f95c07a2d2261f83e75a7`.
- A late subscription never blocks sync.

## Reports (from server tables)

| Method and path | Auth | Answer |
| --- | --- | --- |
| GET /reports/summary?from=&to=&branch= | user | `Summary`, below |
| GET /reports/invoices?from=&to=&branch=&cursor=&limit= | user | page of `Invoice`, newest first, taken back ones (`refunded`) too |
| GET /reports/invoices.csv?from=&to=&branch= | user | the same invoices as a file, newest first |
| GET /reports/attention | user | `Attention`, below: how things are now, in the branches that are on |

- `from` and `to` are days, `YYYY-MM-DD`, both included, at most 400 days. Without `to` it is today, without `from` the same day as `to`: no days at all means today. A day begins and ends by the clock of each branch; "today" is by the clock of the server and the time zone of the branch, or of the first one.
- Without `branch`: every branch the user may see, also those turned off. A manager gets `forbidden` for another branch of the account, anyone `not_found` for one of another account.
- A `name` of a person is null when the account does not know them (see `by` above).
- A page of invoices has at most `limit` rows, 1 to 200, 50 when left out. `cursor` is the `next` of the page before; keep the other parameters the same.

`Summary`: refunded sales and those taken back do not count anywhere in it. A sale belongs to the day it was sold, also when it is refunded on another: that day goes down, now and for good, and the day of the refund stays as it was, on the till too. So a day that is over can still change; the money that left the drawer is in the closing of the day it left. `days`, `hours`, `pay`, `users`, `branches`, and `top` with `others`, each add up to `sales`.

```json
{
  "from": "2026-01-01", "to": "2026-01-02",
  "sales": 1250, "profit": 430, "spent": 200, "taken": {"u": 5000, "l": 0}, "count": 3, "average": 417,
  "days": [{"day": "2026-01-01", "sales": 0}, {"day": "2026-01-02", "sales": 1250}],
  "hours": [{"hour": 0, "sales": 0}, {"hour": 9, "sales": 1250}],
  "pay": [{"pay": "usd", "sales": 1000}, {"pay": "lbp", "sales": 0}, {"pay": "card", "sales": 0}, {"pay": "debt", "sales": 250}],
  "users": [{"id": "0b0e...", "name": "رنا", "sales": 1000}, {"id": "77aa...", "name": null, "sales": 250}],
  "branches": [{"id": "91c2...", "name": "الفرع الأول", "sales": 1250, "count": 3}],
  "top": [{"name": "خبز عربي", "qty": 9, "sales": 900}],
  "others": {"qty": 2, "sales": 350}
}
```

- `profit` is sales less what the goods cost, before expenses. `spent` is the expenses, those paid in lira at the dollars they were worth then. `taken` is the cash that was taken out of the drawers without being an expense, in cents and in lira; it is in no other number. `average` is a sale's, to the nearest cent, 0 without sales.
- `days` has every day asked for and `hours` always the 24 from 0 to 23 (shortened above), `pay` always these four, `branches` every branch asked for, oldest first. `users` has only who sold, most first.
- `top` is the 10 names that sold the most pieces, `others` everything else together. The same name in two branches is one line, as on the till.

`Invoice`; `total` is after the discount (percent), `customer` is a name or null, `branch` and `by` are as in the summary:

```json
{
  "saleId": "5f0c...", "no": 1042, "at": 1767355200000,
  "branch": {"id": "91c2...", "name": "الفرع الأول"}, "by": {"id": "0b0e...", "name": "رنا"},
  "pay": "debt", "customer": "أبو حسن", "total": 250, "discount": 0, "rate": 89500, "refunded": false
}
```

The file is UTF-8 with a mark that Excel knows it by, separated by commas: branch, number, day and hour in the branch's time, who sold, how it was paid, total in dollars, rate, total in lira at that rate, and whether it was refunded. Its last row is the sum of what counts, so it equals `sales`; a file without that row did not arrive whole. A text that a spreadsheet could run as a formula gets a `'` before it.

`Attention`: `counts` says how many there are of each kind, `items` holds at most the 100 most urgent of each, by kind in this order:

```json
{
  "counts": {"offline": 1, "short_drawer": 1, "low_stock": 1, "debt": 1},
  "items": [
    {"kind": "offline", "branchId": "91c2...", "branchName": "الفرع الأول", "text": "...", "deviceId": "c1d0...", "name": "الكاسة", "lastSeenAt": 1767355200000, "pending": 3},
    {"kind": "short_drawer", "branchId": "91c2...", "branchName": "الفرع الأول", "text": "...", "at": 1767355200000, "by": {"id": "0b0e...", "name": "رنا"}, "diffU": -500, "diffL": 0},
    {"kind": "low_stock", "branchId": "91c2...", "branchName": "الفرع الأول", "text": "...", "itemId": "i1", "name": "حليب", "stock": 4, "min": 5},
    {"kind": "debt", "branchId": "91c2...", "branchName": "الفرع الأول", "text": "...", "customerId": "c1", "name": "أبو حسن", "balance": 3930, "since": 1765540800000}
  ]
}
```

- `text` is one line that can be shown as it is. It does not name the branch. A debt is in dollars, with its lira at the rate of the branch now.
- `offline`: a till in use was not seen for 24 hours, or was enrolled that long ago and never came (`lastSeenAt` null). Longest first.
- `short_drawer`: a closing of the last 7 days where less was counted than expected, in dollars or in lira. `diffU` (cents) and `diffL` (lira) are counted less expected. Latest first.
- `low_stock`: a counted item with `stock` at or under its `min`, as on the till. Those furthest under first.
- `debt`: a customer owes, and nothing was taken off the debt for 21 days. `since` is the last time something was, or when they began to owe if that is later. Times are those of the tills, whatever came first. Biggest first.

## Platform admin (`/api/v1/admin`)

Every route but the login needs the admin's own session cookie; a user's session is nothing here, nor is an admin's outside. The login limit is the one above: phones are counted apart from the portal's, addresses together. Admins are made only on the server, by `mahalli admin create`.

| Method and path | Body -> answer |
| --- | --- |
| POST /login | `{phone, password}` -> `{id, name}` + cookie |
| POST /logout | -> 204 |
| GET /me | -> `{id, name}` |
| GET /overview | -> `{accounts, branches, devices, devicesOnline, trials, late, attention, monthlyCents, offer:{used, limit}}`. Online: seen within the last hour. `monthlyCents` is the sum of `monthlyCents` over all accounts, those in trial, late or stopped too |
| GET /accounts?q=&filter=&cursor=&limit= | -> page of `Account`, newest first. `q` is a part of the name or of a phone of its people; `filter` is `attention`, `trial` or `late` |
| GET /accounts/{id} | -> `Detail` = `Account` and `branchList:[{id, name, area, active, devices:[Device]}]` |
| PATCH /accounts/{id} | `{active}` -> `Detail`. A stopped account cannot sign in and its sessions stop at once; its tills go on selling and syncing |
| GET /plans | -> `[Plan = {id, name, baseCents, perBranchCents, perUserCents, active}]` |
| POST /plans | `{name, baseCents, perBranchCents, perUserCents}` -> 201 `Plan` |
| PATCH /plans/{id} | any of those plus `active` -> `Plan`. New prices hold at once for the accounts that have it. A plan that is not active stays with them, and giving it to another is a `conflict` |
| PATCH /accounts/{id}/subscription | `{planId?, discountPct?, discountUntil?}` -> `Detail`. What is left out stays. A discount needs both its fields the first time; `discountPct: 0` ends it |
| POST /accounts/{id}/payments | `{id?, amountCents, months, note}` -> 201 `Detail`. `id` is a UUID made by the caller: sent again, it is the same payment and counts once. `months` is 1 to 60, `note` may be empty |
| GET /accounts/{id}/payments | -> `[{id, amountCents, months, note, at, paidUntil, by}]`, newest first |
| GET /offer | -> `{used, limit, discountPct, months}`, the launch offer |
| PATCH /offer | `{limit?, discountPct?, months?}` -> the same, written in the audit as `offer_changed` with an empty (all zero) `target`. What is left out stays; it holds for first payments from then on. `limit` below `used`: `conflict` |
| GET /audit?account=&cursor=&limit= | -> page of `{id, at, action, target, account:{id, name}?, by:{name, admin}?, details?}`, newest first. No `by`: a command on the server. `details` is there only for what admins changed: the rest is the shop's own business |

`Account = {id, name, phone, active, branches, users, lastSeenAt, pending, attention, subscription:{status, until, plan:{id, name}?, discount:{pct, until}?, monthlyCents?}}`. `phone` is the first active owner's. `branches` and `users` count the active ones, `lastSeenAt` is the latest and `pending` the sum over tills in use: not revoked, in an active branch. Without a plan there is no `monthlyCents`.

`attention` says why an account needs us, and is empty when it does not: `offline`, a till in use was not seen for 24 hours (or was enrolled that long ago and never came); `unsent`, a till has more than 50 `pending`; `late`, the subscription is.

A page has at most `limit` rows, 1 to 200, 50 when left out. No admin answer holds a shop's sales, items, customers or debts. A test walks every admin response for this.

## Subscription maths

`monthly = base + perBranch * active branches + perUser * active users`, less `discountPct` until `discountUntil`, rounded half up to the cent. Status: `trial` until `trialEnds`, `active` until `paidUntil`, then `late`. A payment moves `paidUntil` on by calendar months, from the latest of now, `trialEnds` and `paidUntil`: paying early loses nothing, and late days are not owed. The day of the month on which the paid months began is kept: from 31 January, one month ends on 28 February and the next on 31 March, so paying month by month ends where paying for all of them at once does. After a gap the day of the new payment counts.

A launch offer (how many accounts, what percent, how many months) lives in the one row of `launch_offer`: an account takes a place with its first payment, atomically, until places run out, and its discount runs from where that payment's months begin. An account with a discount still running keeps its own and takes no place. All amounts and limits are data, not code; the offer starts with no places, and there is no plan, until an admin sets them.

## WhatsApp

| Method and path | Auth | What |
| --- | --- | --- |
| GET /webhook/whatsapp | Meta | Its handshake: the right `hub.verify_token` gets `hub.challenge` back as plain text, anything else `forbidden` |
| POST /webhook/whatsapp | Meta | Signed with `X-Hub-Signature-256`; a wrong or missing signature is `unauthorized` and nothing is stored. Answers 200 at once and works from a queue; a message id seen before is ignored |
| GET /me/summary | user | -> `{hour, waitingForMessage, ourPhone}`: when this user gets the daily summary, 0 to 23 by the clock of their first branch, or null for never, which is how everyone starts. `waitingForMessage` is true when an hour is chosen but nothing goes out yet, because they have not written to our number, `ourPhone` (E.164), from the phone they have now |
| PATCH /me/summary | user | `{hour}` -> the same |

All four answer `not_found` while the server has no keys for WhatsApp. How to go live, the settings and the template: `docs/whatsapp.md`.

- **Who.** A sender is matched to an owner or manager by phone, and gets what the portal would show them: a manager only the branches given. Anyone else, also someone turned off, a cashier or a stopped account, gets the same polite line once a day (UTC) and no information.
- **What.** `1` today, `2` yesterday, `3` low stock, in either script, or common words for them. Other text goes to the `Assistant`, if there is one, which picks one of these reports and never writes a number itself; anything else it says, or a failure, gives the menu. A person gets at most 20 answers in an hour, which begins with their first message; then one line that says so, then nothing until it is over. The numbers are those of `/reports/summary` and `/reports/attention`. With several branches the answer lists each and the total, up to 25 lines.
- **Daily summary.** Once a day for each person who chose an hour and has written to us, over the branches they reach. Sign-up does not check whose a phone is, so without a message from it we would write to strangers; when the phone of a user changes, the new one has to write first. An hour before 12 tells of the day before, a later one of the day so far. When the server was down at the hour, or the hour chosen has passed, it goes out late on the same day; after midnight it is left out.
- **Sending.** Everything passes through an outbox with a dedupe key. What Meta cannot take now is tried again after 10 seconds, then twice as long each time up to an hour, or as long as Meta asks, for 24 hours. What it refuses is not tried again. One that Meta may have taken without our hearing of it (no answer after we reached it, or a server that died) is sent once more and then given up, so nobody gets it more than twice. What waited is not sent to someone who was stopped, changed their phone or lost one of its branches since.
