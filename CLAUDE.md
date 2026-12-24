# Mahalli

A point of sale for small shops, with an owner portal and a platform admin. Goals: `docs/goals.md`. Read `docs/architecture.md` and `docs/api.md` before you change code; they are the contract. If a task needs the contract to change, change the document in the same pull request and say so in its description.

## How work happens

1. One issue, one branch (`issue-<n>-<slug>`), one pull request that says `Closes #<n>`.
2. Tests first. The first commit on the branch holds the tests for the acceptance criteria, failing. Then the code that makes them pass. Never weaken or skip a test to get green.
3. `./gate.sh` must pass before you push. CI runs the same gates.
4. Another reviewer, not the author, reads every pull request against `docs/review.md`.
5. Leave out of scope what the issue leaves out; open an issue for what you find.

## Rules the gates enforce

- Function complexity at most 10 (clippy `cognitive_complexity`, eslint `complexity`), files at most 400 lines, functions at most 60.
- No dependency cycles: Rust layers are crates (`domain` <- `store`, `whatsapp` <- `api` <- `server`); web folders follow `docs/architecture.md` and are checked by dependency-cruiser.
- No `unwrap`, `expect` or `panic` in Rust outside tests. No `any` in TypeScript.
- No secret, token, phone number of a real person, or business plan in this repository: it is public.

## Rules only a reader can check

- Money is whole cents and whole lira. Never a float.
- Every query that reads a shop's data takes the account from the session or device, never from the request body or path alone.
- A sale never waits for the network, and never fails because of it.
- Words on screen are Lebanese Arabic from `design/voice.md`; colours, sizes and components come from `design/`.
- Comments say why, not what.
