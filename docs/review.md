# Review

The standards a reviewer holds a pull request to. How a review is done and handed over: `.claude/agents/reviewer.md`.

Ask for changes only for: a wrong result, a missing acceptance criterion or a criterion without a test that can fail, data of one account reachable from another, a security fault, a sale that can be lost or doubled, a broken layer rule, or code the next person cannot follow. Style that the gates accept is not a finding.

Check in this order:

1. Who can call this, with whose ids?
2. What happens twice, at the same time, out of order, and with the network cut in the middle?
3. Queries: index used, no query in a loop.
4. What was there before: a till with yesterday's version, events already stored, a server restored from a backup.
5. Money: each amount against one worked out by hand, in dollars and in lira.
6. Names, size and layers. No pattern copied only because the file next to it has it. Comments say why, not what.
7. Tests: none loosened, none that waits for a clock or a port it does not own.
