# UI

What `web/src/ui` and `web/src/app` give to the screens. The look comes from `design/`; do not style a button, a row or a card again in a screen.

See every component in every state: `cd web && npm run dev`, then open `/gallery`. It is not in the built app.

```tsx
import { Button, CartLine, Money } from '../ui/index.ts';
```

`ui` knows nothing of the shop: text goes in ready (`usd(665)`, not `665`), and taps come out as callbacks.

## Rules

- Every amount in a sentence goes through `Money`: `<Money>{usd(total)}</Money>`. Props called `price`, `sum` or `value` of `KpiStrip`, and `text` of `BarChart` do it themselves.
- One `Button kind="main"` in a screen, or one `done` to finish a sale.
- Everything to tap is at least 48 px (`--touch-min`). The design draws small buttons at 44; issue #8 asks for 48.
- On a dark ground of your own set `--focus: var(--sun)`, so the focus ring shows.
- Under 820 px a screen is one column. Use `@media (max-width: 819.98px)`.
- Something a cashier taps fast is a `Tap` (`src/ui/Tap.tsx`), not a `<button>`: a browser drops the `click` of two thumbs that overlap. Tiles, pads, keys and `+`/`−` are.
- Say what happened with a toast and offer to take it back. Never ask «متأكد؟».

## Selling

| Component | Props |
| --- | --- |
| `Button` | `kind`: `plain` `main` `done` `action` `ok` `debt` `danger` `ink` `sun` `white` `link`; `small`, `wide`, and everything a `<button>` takes |
| `ProductTile` | `name`, `price`, `left?`, `low?`, `color` (the item's category), `qty`, `onAdd`. Put them in `<div className="mh-tiles">` |
| `CartLine` | `name`, `sum`, `qty`, `onMore`, `onLess` |
| `MoneyKeys` | `onUsd(cents)`, `onLbp(lira)`, `onExact()` |
| `Key` | `kind`: `usd` `lira` `ink`; `onClick`, `disabled?`, text. Three in a row: `<div className="mh-keys__row">` |
| `Chips` | `label`, `options: {id, label}[]`, `value`, `onChange(id)`, `look`: `scroll` `wrap` `fill` `equal` `ink` |
| `Money` | text |

## Typing

| Component | Props |
| --- | --- |
| `Field` | `label`, `value`, `onChange(text)`, `hint?`, `error?`, `big?`, and what an `<input>` takes (`type`, `inputMode`, `disabled`, `focusHere`) |
| `SearchField` | `label`, `value`, `onChange(text)` |
| `TextArea` | `label`, `value`, `onChange(text)`, `onPaste?` |
| `Select` | `label`, `options: {id, label}[]`, `value`, `onChange(id)`, `hint?`. For more choices than `Chips` can show |
| `NumberPad` | `label`, `value`, `onChange(text)`, `extra?`: `.` for dollars, `000` for lira; `focusHere?`. The value is text for `parseNumber` |
| `PersonButton` | `name`, `chosen`, `onPick`. On `--ink`, in `<div className="mh-people">` |
| `PinPad` | `onDone(pin)`, `message?`, `disabled?` (while the PIN is checked), `focusHere?`. On `--ink`. It empties itself after 4 digits |
| `Switch` | `checked`, `onChange(checked)`, `disabled?`, text |

## Places and lists

| Component | Props |
| --- | --- |
| `Nav` | `items: {id, label, icon}[]`, `current`, `onGo(id)`, `phone?`: up to 4 ids that stay at the bottom of a phone. The rest go behind «المزيد», which calls `onGo('more')`. Put it first in `<div className="mh-app">`, which places it right or bottom |
| `Table` | `caption`, `columns: {id, label, cell(row), width?}[]`, `rows`, `rowKey(row)`, `onPick?(row)`, `selected?` (a key), `empty?`, `minWidth?` |
| `Card` | `title?`, `side?`, `tone`: `surface` `ink` `sun` `ok`; `flush?` for a list of rows |
| `ListRow` | `title`, `meta?`, `value?`, `onPick?`, `selected?` |
| `Facts` | `rows: {label, value, id?}[]`; `id` when labels repeat |
| `Sheet`, `Dialog` | `title`, `onClose`. Open while it is on the page: `{open && <Sheet …>}`. Use `Field error` inside, because a toast is behind it |
| `Empty` | `title`, `hint?`, `icon?`, `action?` |

## Numbers and notices

| Component | Props |
| --- | --- |
| `KpiStrip` | `items: {label, value, note?}[]`, `light?` |
| `BarChart` | `title`, `bars: {label, value, text}[]` (at most 8, oldest first), `heads?`. A screen reader gets the same as a table |
| `RankList` | `title`, `rows: {label, value, text?}[]`, biggest first |
| `AskCard` | `title`, `hint?`, `yes` and `no`: `{label, onClick}` |
| `AlertRow` | `title`, `reason`, `tone`: `danger` `debt`; `action?: {label, onClick}` |
| `Toast` | Only the look; screens use `useToast` |
| `Icon`, `DoneMark`, `Logo` | `name` and `size`; the names are in `src/ui/icons.ts` |

Text sizes are classes with the names of `design/tokens.json`: `mh-amount-hero`, `mh-amount`, `mh-amount-kpi`, `mh-question`, `mh-title`, `mh-section`, `mh-meta`.

## `src/app`

- `useToast()` gives `say(text, undo?)`: `say('تسجّلت الدفعة', undo)`. It stays 4 seconds, longer under a finger or the keyboard.
- `usePath()` gives the path and `go(path, { replace? })` changes it without loading the page.
- `Router` picks the door; `main.tsx` lists the doors. `/` takes every path no other door does, so `/stock` is the till.
- `ErrorBoundary` is around each door. Put one around a part that may break alone.

Each door is its own chunk under `assets/till`, `assets/owner` or `assets/admin`, whatever it imports later. The service worker leaves out the last two.

## Tests

- `test/ui.test.tsx` and `test/app.test.tsx`: what they do. `e2e/gallery.spec.ts`: how they look and feel. A new component in `src/ui/index.ts` must have a `Show` in `src/gallery`, or the test says so.
- The test of an amount between Arabic words compares two pictures taken in the same browser, so there is no picture in the repository to keep up to date.
- `E2E_PORT=4181 ./gate.sh e2e` uses another port, and that port plus 1000 for the gallery. Build first.
