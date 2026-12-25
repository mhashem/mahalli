# Data on a till

For who writes the screens (`src/till`), and for who changes `src/data`.

## For the screens: `useTill()`

```ts
const till = useTill(); // src/app/useTill.ts. One till per page, however many components ask
```

| Gives | What it is |
| --- | --- |
| `ready` | False until the disk was read once. Show nothing of the shop before that |
| `problem` | Null, or why the disk could not be read, in words to show |
| `device` | `{id, name, number, branchId}`, or null: this browser is not a till yet, show enrolling |
| `branch` | `{name}` or null before the first sync |
| `subscription` | `{status: 'trial' or 'active' or 'late'}` or null. Never a reason to stop a sale |
| `people` | `User[]`: the active people of the branch. Names for `event.by` come from here |
| `user` | Who signed in here, or null. A reload asks for the PIN again, and so does a move to another branch, in every tab. A new role or name from the portal counts at once; someone turned off there stays until they sign out |
| `state` | The domain's `State`. The same object as long as nothing happened |
| `newest()` | `state` as it is this moment. For what a tap does: the screen may not have been drawn since the last event |
| `undoable` | The event that `undo()` would take back now, or null: hide the button |
| `connection` | `{status, pending, lastSyncAt}`. `pending` is how many events the server lacks. `status` is `connecting`, `online`, `offline` (tries by itself) or `refused` (the owner stopped this device: sync has stopped until `enroll`, selling goes on) |
| `rejected` | `{event, reason}[]`: what the server can never take. Not counted in `state`; show the count and the list |
| `persistent` | False: the browser may delete the data when the device is nearly full |

| Does | How it ends |
| --- | --- |
| `start()` | Reads the disk again after a `problem` |
| `record(body)` | Resolves with the event when it is on disk. Print from that event: for `sold`, the invoice number is given at that moment, the next of this till's own series (show it with `invoiceLabel`), and the `no` in the body is ignored. Rejects with an error whose `message` can be shown (disk full, nobody signed in, ...), and then nothing was recorded: keep the cart |
| `recordAll(bodies)` | The same for things that belong together, such as 500 items of a sheet: one write to the disk, all or none |
| `undo(eventId?)` | True when `undoable` was taken back. False when something newer happened, for example in another tab, or when `undoable` is not the event that was named |
| `signIn(userId, pin)` | True when the PIN is right. Works offline |
| `signOut()` | |
| `enroll({id, name, number, branchId, token})` | From the answer of `GET /device`, asked with the token that `POST /branches/{id}/devices` gave. The same branch again only changes the token. Another branch is refused while events wait to be sent. When this device's token was stopped they cannot go: the message then names the old branch and says to enroll for it first, and to move after |
| `syncNow()` | For a "try now" button. Resolves when the try is over |

Make one `saleId` per cart and keep it when the person presses again: two `sold` with one `saleId` count once.

`useNewVersion()` (`src/app/useNewVersion.ts`) gives null, or a function that moves to the waiting version by reloading this tab. Offer it as a button, away from an open cart. Nothing reloads by itself. After a move, other tabs still run the old version until they are reloaded.

`call(method, path, {body, token})` (`src/data/api.ts`) is the client for every other endpoint. It ends by its timeout at the latest and throws `ApiError {status, code, message, retryAfter}`; `message` can be shown.

## How it works

IndexedDB `mahalli`: `log` (the server's events by `seq`), `outbox` (own events that have not come back yet, by `n`), `aside` (rejected), `checkpoint`, `meta` (device, counters, how far we pulled, people). `state = fold(log, then outbox)`.

- **One transaction for each step.** IndexedDB makes overlapping transactions wait, across tabs too. So numbers are given once, and an own event moves from `outbox` to `log` in one step: it always counts exactly once.
- **Accepted is not arrived.** An accepted event stays in `outbox`, marked, until it comes down in its place. It is not sent again.
- **Too early is not refused.** What the server puts in `retry` stays in `outbox` and is passed over for the rest of that sync, so it holds up nothing but what belongs to it: its `undone`, and events about its sale, customer or item (`domain/waiting.ts`).
- **The server went back in time.** A server put back from a backup answers `log_changed`. The till then pulls the whole new log, in memory, while the screens go on with the old one. When it is complete, one transaction puts it in place, and every own event it lacks waits in `outbox` again (`log` marks the own ones with their `n`). An accepted event that did not come down by the end of a pull was lost too, and goes again. After such a move `era` is one higher; it is how a checkpoint, a tab or a late answer is known to belong to the old log. Two things are not covered: events a till made in a branch that it left and came back to are not known as its own any more, and with a very long log a sale can wait some seconds while the new one is written.
- **One tab syncs at a time** (Web Lock). Where there are no locks an event may be sent twice; the server's ids make that harmless.
- **The disk is the truth.** After a write a tab tells the others through a `BroadcastChannel`, and they read what is new (`book.ts`); each try to sync reads too, in case a tab was killed before it could tell. A sale made while such a read runs is kept, by its `n`.
- **Waiting.** After a failure: 1 s, doubled up to 60 s, half of it by chance, and fewer events each time so that a slow line gets through. At once on `online` and when the page is shown.

### The checkpoint

Adding up 100,000 events at every start is slow, so the sum of the older ones is kept (`ledger.ts`). It has to stay right when something is taken back later:

- Another till's `undone` can name an event inside the sum. That is noticed when it arrives (or at the next start), and the sum is made again from `log`.
- This device's own `undone` must never do that, because the server may still refuse it. So the checkpoint stays 500 events behind and stops before anything whose taking back is not settled, and `undo` refuses an event older than that.
- A checkpoint from other code is wrong: raise `STATE_VERSION` in `domain/state.ts` when the same events would add up differently. A test reminds you.
