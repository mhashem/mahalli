# Mahalli

A point of sale for small shops in Lebanon: the till `/`, the owner's portal `/owner`, the platform admin `/admin`. Rust and PostgreSQL in `backend/`, React in `web/`. The repository is public.

## Where things are

- Starting, reviewing, testing or answering an issue: your role in `docs/agents/loop.md`. One role per context.
- Any change to code: `docs/architecture.md` (layers, words, the list of events) and the part of `docs/api.md` you touch. They are the contract; a pull request that changes the contract changes the document.
- What done means: `docs/goals.md`.
- Screens: `docs/ui.md` for components, `docs/till-screens.md` for the till, `design/` for the look, `design/voice.md` for the words.
- The till's storage and sync: `docs/till-data.md`. WhatsApp: `docs/whatsapp.md`. Who can reach what: `docs/security.md`.

## Commands

- `./gate.sh` runs what CI runs for `backend` and `web`; `./gate.sh backend`, `web` or `e2e` runs one. Tests need PostgreSQL 16 at `DATABASE_URL`.
- After a change to `web/src/domain` or `backend/crates/domain`: `npm run fixtures` in `web/`, then both gates. The two must add up the same events to the same cent.

## What no gate can see

- Money is whole cents and whole lira. A movement of money keeps the notes of each currency and the rate of its moment.
- The account in every query comes from the session or the device.
- A sale is written on the device first; the network comes after.
- Events are only added. An old till still sells while the server is new: a new field is optional, and a new event type is safe for a till that does not know it.
- Words on screen are Lebanese Arabic, for someone who never used a computer.
- Secrets, real phone numbers, prices and plans of the business stay out of the repository.
