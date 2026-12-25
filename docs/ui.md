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
- Back closes what is on top. `Sheet` and `Dialog` do it by themselves; anything else that opens over something calls `useBack(open, close)` (`ui/useBack.ts`). Each open thing has one entry in the browser's history, which goes when it is closed in another way, and Forward opens nothing again.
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
| `TwoPrices` | text, `other`: the same amount in the other currency, small under it |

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
| `Nav` | `items: {id, label, icon, count?}[]`, `current`, `onGo(id)`, `phone?`: up to 4 ids that stay at the bottom of a phone. The rest go behind «المزيد», which calls `onGo('more')`. Put it first in `<div className="mh-app">`, which places it right or bottom. With `title` the words stand next to the icons |
| `Table` | `caption`, `columns: {id, label, cell(row), width?}[]`, `rows`, `rowKey(row)`, `onPick?(row)`, `selected?` (a key), `empty?`, `minWidth?` |
| `Card` | `title?`, `side?`, `tone`: `surface` `ink` `sun` `ok`; `flush?` for a list of rows |
| `ListRow` | `title`, `meta?`, `value?`, `onPick?`, `selected?` |
| `Facts` | `rows: {label, value, id?, note?}[]`; `id` when labels repeat, `note` smaller under the label |
| `Sheet`, `Dialog` | `title`, `onClose`. Open while it is on the page: `{open && <Sheet …>}`. Use `Field error` inside, because a toast is behind it |
| `Empty` | `title`, `hint?`, `icon?`, `action?` |

## Numbers and notices

| Component | Props |
| --- | --- |
| `KpiStrip` | `items: {label, value, note?}[]`, `light?` |
| `BarChart` | `title`, `bars: {label, value, text, exact?}[]` (at most 8, oldest first; `exact` is for the table when `text` is rounded), `heads?`. A screen reader gets the same as a table |
| `RankList` | `title`, `rows: {label, value, text?}[]`, biggest first |
| `AskCard` | `title`, `hint?`, `yes` and `no`: `{label, onClick}` |
| `AlertRow` | `title`, `reason`, `tone`: `danger` `debt`; `action?: {label, onClick}` |
| `Toast` | Only the look; screens use `useToast` |
| `Icon`, `DoneMark`, `Logo` | `name` and `size`; the names are in `src/ui/icons.ts` |

`src/domain/words.ts` says counts, times and dates: `counted(2, WORDS.branch)` «فرعين», `ago(at)` «من 5 ساعات», `daysUntil(at)`, `date(at)`.

`src/domain/days.ts` is for the days of a report by the clock of the shop: `dayIn(zone)`, `addDays`, and `dayBars` and `hourBars`, which fit any range in the 8 bars of a `BarChart`.

Text sizes are classes with the names of `design/tokens.json`: `mh-amount-hero`, `mh-amount`, `mh-amount-kpi`, `mh-question`, `mh-title`, `mh-section`, `mh-meta`.

## `src/app`

- `useToast()` gives `say(text, undo?)`: `say('تسجّلت الدفعة', undo)`. It stays 4 seconds, longer under a finger or the keyboard.
- `usePath()` gives the path and `go(path, { replace? })` changes it without loading the page.
- `usePlace('/admin')` gives `{parts, query}`: at `/admin/accounts/7?filter=late` they are `['accounts', '7']` and the filter. Keep a search, a filter or a range in the query, so that going back finds it again.
- `Router` picks the door; `main.tsx` lists the doors. `/` takes every path no other door does, so `/stock` is the till.
- `useWide()` says whether there is room for a table: 820 px and more.
- `ErrorBoundary` is around each door. Put one around a part that may break alone.

### Talking to the server, for the owner's portal and the admin

```tsx
const Way = (way: WayIn) => <SignIn title="محلّي" {...way} />;
<SessionGate door="" signIn={Way}>…</SessionGate> // the admin's is door="/admin"

const { me, send, signOut } = useSession<Me>();
const branches = useFetch<Branch[]>('/branches');
const save = useSending(async () => {
  branches.put(await send('POST', '/branches', form)); // or reload(), when the answer is another thing
  onClose();
});
return <Loaded from={branches}>{(list) => …}</Loaded>; // save.run, save.busy, save.error
```

- `SessionGate` asks `/me` once and shows its children, or `signIn`. When the server ends the session, the next call shows `signIn` in the same place: the address does not change, so after signing in they are back on the same page. `signIn` gets `enter(me)`, which a sign up calls too.
- `send(method, path, body?)` is the only way to call: it adds the header and notices an ended session. It throws an `ApiError`, whose `message` is ready to show.
- `useFetch(path)` gives `{data, error, busy, reload, put}`. Another path starts empty. `usePages(path)` is for lists with `cursor`: `data` is all rows so far, and the old rows stay until those of a new search come. Put `<More of={list} />` under it.
- `Loaded` says that it is on its way, or what went wrong with a way to try again. `useSending` sends once however often a button is tapped; `<Problem text={save.error?.message} />` goes over that button.
- `useSettled(text)` is a search that has stood still for a moment.

Each door is its own chunk under `assets/till`, `assets/owner` or `assets/admin`, whatever it imports later. The service worker leaves out the last two.

## Tests

- `test/ui.test.tsx` and `test/app.test.tsx`: what they do. `e2e/gallery.spec.ts`: how they look and feel. A new component in `src/ui/index.ts` must have a `Show` in `src/gallery`, or the test says so.
- The test of an amount between Arabic words compares two pictures taken in the same browser, so there is no picture in the repository to keep up to date.
- `e2e/server/test.ts` is for tests against the real server: `import { expect, test } from './server/test.ts'`. Each test gets the real program (built once with cargo) on a port and an empty database of its own, and `page` opens the built app on it. `signUp({account, name, phone})` gives an owner who calls the api, `admin` a platform admin; both have `get` and `send`. `server.sql()` is for what no route can do, such as time that passed, and `server.stop()` and `start()` cut it and bring it back. It needs PostgreSQL, `psql` and cargo; `DATABASE_URL` says which PostgreSQL.
- `PICTURES=/tmp/owner npx playwright test e2e/owner/every-page.spec.ts` also saves a picture of every page and sheet of the owner's portal at each width.
- `E2E_PORT=4181 ./gate.sh e2e` uses another port, and that port plus 1000 for the gallery. Build first.
