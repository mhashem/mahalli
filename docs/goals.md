# Goals

What done means. Every issue names the goals it serves, and every goal has a test that can fail.

| Goal | Done when |
| --- | --- |
| G1 No learning | A first sale takes at most 3 taps after the items are in, and every action can be taken back |
| G2 Selling never stops | With the server off, the network cut or the page reloaded mid-day, sales go on, and each reaches the server exactly once |
| G3 Right numbers | Client and server add up the same events to the same state, to the cent, on shared fixtures and random histories |
| G4 Many branches, many users | An owner runs several branches; each user reaches only the branches given to them |
| G5 Nobody sees another shop | Every endpoint is tested with another account's id and answers 404 |
| G6 Reports | Day, week and month; per branch and across branches; totals equal the sum of invoices |
| G7 Platform admin | All accounts, branches, users, connection health and subscriptions, without any shop's sales figures |
| G8 Billing ready | An amount can be worked out from a plan, the number of branches and the number of users |
| G9 WhatsApp ready | Webhook, answers and daily summary tested end to end against a fake Meta; going live needs only keys |
| G10 Fast | p95 under 50 ms for sync of 50 events and for a month report over 1,000,000 sale lines, on 2 cores; first screen usable in under 2 s on a slow phone profile |
| G11 Safe | OWASP API top 10 reviewed; no known vulnerable dependency; secrets hashed; rate limits on every login |
| G12 Easy to run | One container and one Postgres; health checks; migrations on start; restore from backup tested |
