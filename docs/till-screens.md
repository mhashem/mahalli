# The till's screens

For who adds or changes a screen in `web/src/till`. The data comes from `useTill()` (`docs/till-data.md`), the look from `docs/ui.md`.

## A new screen

`screens.ts` lists every screen: address, name, icon and who may see it. Give its line a `show`, and it is in the navigation:

```ts
{ id: 'stock', name: 'بضاعة', icon: 'stock', who: BOSS, show: later(() => import('./stock/Stock.tsx')) },
```

- It takes no props. The frame (`shell/`) gives it the title, the navigation, the connection sign, the lock and an `ErrorBoundary`, and a person: `user` is never null inside.
- It fills `.shell__screen`, which does not scroll: scroll inside it.
- `later` is `lazy` that also works offline on the very first visit: the code of every screen is loaded while the PIN is typed, because a service worker does not serve the page that installed it.
- With more than five screens a phone keeps four at the bottom and puts the rest behind «المزيد».

## Rules

- **Read the newest state in a tap.** `state` is what was drawn. After an `await record(...)`, and when two taps come at once, use `newest()` of `useTill`.
- **Nothing the server refuses is written.** `domain/limits.ts` says what that is (`fixtures/limits.json` keeps it equal to `domain::check`). Say it while the person types; `record` of `useTill` refuses what is left.
- After `record`, `say('انحفظ', undo)`.
- A scanner is heard with `useScanner` (`scan/`), wherever the focus is, but not while a sheet is open. `invoiceOf(code)` (`receipt/barcode.ts`) gives the number of the invoice when the code is from a receipt.
- A sheet where people type calls `useNoScan(remember)`: a scanner there would write its code as a price or a name. `remember` gives back a function that puts the sheet as it was and says `SCANNED`.
- What lies over something and is not a `Sheet` or `Dialog` calls `useBack(open, close)` (`docs/ui.md`), so that Back closes it. Inside the till go to another screen with `go(path, { replace: true })`: from any screen Back goes to the selling one.
- To print a receipt again, put `<Receipt sale shop customer />` on the page and call `window.print()`.

## What the screens share: `kit/`

- `Panes`: a list and what is chosen in it, next to each other or one after the other on a phone. `.cards` in `kit.css`: cards next to each other as long as they fit.
- `useWrite()`: `write(body, said)` records one thing, says it and offers to take that very thing back. `writeAll(bodies, said, back)` does it for things that belong together; the log takes back only its last event, so `back` gives the events that put things as they were. A second tap while the first is being written does nothing.
- `typedCents`, `typedLira`, `typedCount`, `typedRate`: what a box holds, or what to do about it, within the limits of the server.
- `MoneyBoxes` is an amount in dollars, lira or both, with the other currency under each; `readBoxes` gives the notes, `MoneySheet` asks for them. `pay` and `spend` (`domain/payment.ts`) make the `amount` and `notes` of an event from them.
- `After` says what is left after the notes that are typed, or what goes back; the lira it shows pay all of the rest. `Shortage` (`drawer/`) is the word before saving when the drawer does not have the notes that go out: every sheet that takes money out of the drawer shows it, and nothing is blocked.
- `Moves` is what made a debt bigger and smaller, with the notes of each payment, for customers and suppliers.
- `Both` shows dollars with their lira: give it the rate of the event, or today's for what is still owed.
- `AmountSheet` asks for one number, `useMore` shows a long list 100 at a time, `useNames` gives the name of a person.

Things that are not in the code of a screen:

- **An item form keeps only what was typed.** The other boxes show what is true now, and a count is written only when someone typed one, so saving a price never undoes a sale of another till (`stock/form.ts`).
- **The import** (`stock/import/`) is four steps without a screen: `decode` (bytes to text), `readTable` (text to cells), `guess` (what each column is), `plan` (what would be written, and every row that would not, with its number and why). Name and price are needed; anything else that cannot be read is left out with a note. Goods that are in the shop are found by barcode, then by name, and changed, so the same sheet twice changes nothing. To teach it a word for a column, add it to `WORDS` in `columns.ts` with a line in `test/screens/import.test.ts`.
- **A cashier who counts blind** gets no number of the drawer at all, not even the sales, because they add up to what must be there (`drawer/count.ts`).

## From a new device to a sale

`TillApp` shows one step at a time: `Enroll`, `Install` (once), `Login`, `Shell`.

- The owner's QR holds `<PUBLIC_URL>/#enroll=<token>`. The code is taken out of the address before anything is drawn. `GET /device` says whose it is.
- 5 wrong PINs wait 30 s (`enter/pin-guard.ts`, on the device, so a reload does not help). A scan is not a wrong PIN: after a key as fast as a scanner's the check waits 250 ms for more of them (`useIsScan`).
- The screen locks after `lockMinutes()` without a touch, 5 when nobody chose. `setLockMinutes` is for the settings screen.
- The device's clock is compared with the `Date` of `/healthz`. More than 3 minutes says so.
- `/customer` is the screen that faces the customer. It hears the till through a `BroadcastChannel`, so it is another window of the same browser.

## The sale

`sell/flow.ts` is the whole sale as plain functions: a tap in, the next state and perhaps a word to say out. `useSale` keeps it (`sell/kept.ts`) in `sessionStorage`, so an invoice outlives a reload, the lock and other screens.

- No key pressed means that the customer gave the exact amount in dollars: from a phone's shelf to a finished sale is then 3 taps.
- A copy in `localStorage` brings the invoice back when the app was closed, for an hour. Only one open page writes and reads it, the one that holds a Web Lock, so two tabs never get the same invoice; a second tab keeps its own only in the tab until the first is closed, and then gets the invoice of the first if it has none, also while it sells.
- Back goes from the money to the invoice, on a phone from the invoice to the shelf, and from a finished sale to the next one.
- The shelf draws 60 tiles first and the rest right after, so a big shop does not wait after the PIN.
- An undo opens the invoice again, with another `saleId`.

## Tests

`e2e/screens` runs the built app with its service worker in front of the pretend server of `test/till`. `check(page)` of `site.ts` is axe and "no English on the screen"; call it on every new screen.
