# The till's screens

For who adds or changes a screen in `web/src/till`. The data comes from `useTill()` (`docs/till-data.md`), the look from `docs/ui.md`.

## A new screen

`screens.ts` lists every screen: address, name, icon and who may see it. Give its line a `show`, and it is in the navigation:

```ts
{ id: 'stock', name: 'بضاعة', icon: 'stock', who: BOSS, show: lazy(() => import('./stock/Stock.tsx')) },
```

- It takes no props. The frame (`shell/`) gives it the title, the navigation, the connection sign, the lock and an `ErrorBoundary`, and a person: `user` is never null inside.
- It fills `.shell__screen`, which does not scroll: scroll inside it.
- `lazy` is safe offline: the service worker brings all of `assets/till` with the first visit.
- With more than five screens a phone keeps four at the bottom and puts the rest behind «المزيد».

## Rules

- **Read the newest state in a tap.** `state` is what was drawn. After an `await record(...)`, and when two taps come at once, use `newest()` of `useTill`.
- **Nothing the server refuses is written.** `domain/limits.ts` says what that is (`fixtures/limits.json` keeps it equal to `domain::check`). Say it while the person types; `record` of `useTill` refuses what is left.
- After `record`, `say('انحفظ', undo)`.
- A scanner is heard with `useScanner` (`scan/`), wherever the focus is, but not while a sheet is open. `invoiceOf(code)` (`receipt/barcode.ts`) gives the number of the invoice when the code is from a receipt.
- A sheet where people type calls `useNoScan(remember)`: a scanner there would write its code as a price or a name. `remember` gives back a function that puts the sheet as it was and says `SCANNED`.
- To print a receipt again, put `<Receipt sale shop customer />` on the page and call `window.print()`.

## From a new device to a sale

`TillApp` shows one step at a time: `Enroll`, `Install` (once), `Login`, `Shell`.

- The owner's QR holds `<PUBLIC_URL>/#enroll=<token>`. The code is taken out of the address before anything is drawn. `GET /device` says whose it is.
- 5 wrong PINs wait 30 s (`enter/pin-guard.ts`, on the device, so a reload does not help).
- The screen locks after `lockMinutes()` without a touch, 5 when nobody chose. `setLockMinutes` is for the settings screen.
- The device's clock is compared with the `Date` of `/healthz`. More than 3 minutes says so.
- `/customer` is the screen that faces the customer. It hears the till through a `BroadcastChannel`, so it is another window of the same browser.

## The sale

`sell/flow.ts` is the whole sale as plain functions: a tap in, the next state and perhaps a word to say out. `useSale` keeps it in `sessionStorage`, so an invoice outlives a reload, the lock and other screens.

- No key pressed means that the customer gave the exact amount in dollars: from a phone's shelf to a finished sale is then 3 taps.
- An undo opens the invoice again, with another `saleId`.

## Tests

`e2e/screens` runs the built app with its service worker in front of the pretend server of `test/till`. `check(page)` of `site.ts` is axe and "no English on the screen"; call it on every new screen.
