# Review

The reviewer runs the branch, not only reads it. Verdict is one line first: `APPROVE` or `CHANGES`, then findings, worst first, each with file, line, what breaks and how to see it.

Ask for changes only for: a wrong result, a missing acceptance criterion or a criterion without a test that can fail, data of one account reachable from another, a security fault, a sale that can be lost or doubled, a broken layer rule, or code the next person cannot follow. Style that the gates accept is not a finding.

Check in this order:

1. Each acceptance criterion: name the test. Break the code by hand and see that test fail.
2. Who can call this, with whose ids?
3. What happens twice, at the same time, out of order, and with the network cut in the middle?
4. Queries: index used, no query in a loop.
5. Names, size and layers.

When author and reviewer disagree after one round, a third reviewer reads both sides and the code, and decides.
