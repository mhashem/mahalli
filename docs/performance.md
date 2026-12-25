# How fast

## Reports

A month over 1,000,000 sale lines must take under 50 ms, p95 (G10). `scripts/measure-reports.sh` makes an account with a year of sales in 3 branches (`scripts/seed.sql`, then `mahalli rebuild`), starts the release build and asks it over HTTP, one request after the other, each time for another month of the year. It fails when the plan of a month reads a table from end to end.

Its output on 25 December 2026, on a machine that was also building and testing other branches (load 3 to 4 on 2 cores):

- Intel Xeon at 2.10 GHz, 2 cores; PostgreSQL 16.16 as it is installed, `shared_buffers` 128 MB
- 1,002,158 sale lines in 334,152 sales, 500 items; the database is 717 MB; the rebuild took 28 s

| Request | Times | Median ms | p95 ms | Slowest ms |
| --- | --- | --- | --- | --- |
| Summary, a month, 3 branches | 240 | 16.3 | 31.8 | 36.9 |
| Summary, a month, 1 branch | 240 | 8.1 | 13.1 | 19.6 |
| Summary, a day, 3 branches | 240 | 3.3 | 6.8 | 39.9 |
| Summary, 400 days, 3 branches | 240 | 134.7 | 210.6 | 256.5 |
| Invoices, first 50 of a month | 240 | 1.6 | 4.7 | 23.6 |
| Invoices, 50 from the middle of 400 days | 240 | 1.9 | 5.7 | 7.5 |
| Attention, 3 branches | 240 | 8.0 | 14.8 | 23.5 |

The file of all invoices: 21341873 bytes in 6.534646 s, 334154 rows. The server used at most 11 MB before it and 13 MB after.

Read from end to end for the months: day_items 0 of 960, day_sales 0 of 960, events 0 of 0, sale_lines 0 of 0, sales 0 of 0
Read from end to end for all of this: day_items 222 of 2400, day_sales 12 of 2376, events 0 of 0, sale_lines 0 of 0, sales 0 of 2445

What this says:

- The summary reads the sums of each day (`day_sales`, `day_items`), never the sales or their lines, whatever the range.
- The time grows with days × branches × different items a day. 400 days read most of `day_items`, so PostgreSQL sometimes reads it from end to end, which is then the shorter way. It is over 50 ms; the goal is the month.
- The file is sent in parts of 1,000 invoices, so its length costs no memory.
- The goal is met with room only while the machine has some. The reviewer ran the script twice more that day while other work kept the 2 cores busier: a month in 3 branches had a median of 25.9 ms and a p95 of 51.8 ms (load 7 to 10), then 35.1 and 60.5 ms (load 9 to 11). One branch stayed under 50 ms (p95 13.4 and 26.0). It was not measured on a quiet machine. The plans were the same: no table read from end to end.

### The plan of a month

The three queries that read a shop's numbers, with `auto_explain`:

```
duration: 2.988 ms  plan:
Query Text: select day, hour, pay, by_user, branch_id, coalesce(sum(count), 0)::bigint as count,
               coalesce(sum(sales), 0)::bigint as sales, least(coalesce(sum(cost), 0), 9223372036854775807)::bigint as cost
             from day_sales where branch_id = any($1) and day between $2 and $3
             group by grouping sets ((), (day), (hour), (pay), (by_user), (branch_id))
MixedAggregate  (cost=256.72..1338.18 rows=387 width=66) (actual rows=53 loops=1)
  Hash Key: day
  Hash Key: hour
  Hash Key: pay
  Hash Key: by_user
  Hash Key: branch_id
  Group Key: ()
  Batches: 1  Memory Usage: 101kB
  ->  Bitmap Heap Scan on day_sales  (cost=256.72..1060.21 rows=4666 width=66) (actual rows=4716 loops=1)
        Recheck Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
        Heap Blocks: exact=62
        ->  Bitmap Index Scan on day_sales_pkey  (cost=0.00..255.56 rows=4666 width=0) (actual rows=4716 loops=1)
              Index Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
duration: 12.490 ms  plan:
Query Text: with goods as (
           select name, sum(qty) as qty, sum(sales) as sales,
             row_number() over (order by sum(qty) desc, sum(sales) desc, name collate "C") as place
           from day_items where branch_id = any($1) and day between $2 and $3
           group by name
         )
         select least(place, $4 + 1) as place, case when min(place) <= $4 then min(name) end as name,
           sum(qty)::bigint, sum(sales)::bigint
         from goods group by least(place, $4 + 1) order by 1
GroupAggregate  (cost=7893.52..7906.02 rows=200 width=56) (actual rows=11 loops=1)
  Group Key: (LEAST(goods.place, '11'::bigint))
  ->  Sort  (cost=7893.52..7894.77 rows=500 width=93) (actual rows=500 loops=1)
        Sort Key: (LEAST(goods.place, '11'::bigint))
        Sort Method: quicksort  Memory: 58kB
        ->  Subquery Scan on goods  (cost=7853.61..7871.11 rows=500 width=93) (actual rows=500 loops=1)
              ->  WindowAgg  (cost=7853.61..7864.86 rows=500 width=117) (actual rows=500 loops=1)
                    ->  Sort  (cost=7853.61..7854.86 rows=500 width=109) (actual rows=500 loops=1)
                          Sort Key: (sum(day_items.qty)) DESC, (sum(day_items.sales)) DESC, day_items.name COLLATE "C"
                          Sort Method: quicksort  Memory: 57kB
                          ->  HashAggregate  (cost=7823.69..7831.19 rows=500 width=109) (actual rows=500 loops=1)
                                Group Key: day_items.name
                                Batches: 1  Memory Usage: 169kB
                                ->  Bitmap Heap Scan on day_items  (cost=1378.92..7639.19 rows=24601 width=29) (actual rows=33916 loops=1)
                                      Recheck Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
                                      Heap Blocks: exact=484
                                      ->  Bitmap Index Scan on day_items_pkey  (cost=0.00..1372.77 rows=24601 width=0) (actual rows=33916 loops=1)
                                            Index Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
duration: 0.055 ms  plan:
Query Text: select coalesce(sum(amount), 0)::bigint from expenses
         where branch_id = any($1) and day between $2 and $3
Aggregate  (cost=28.98..28.99 rows=1 width=8) (actual rows=1 loops=1)
  ->  Bitmap Heap Scan on expenses  (cost=13.64..28.82 rows=63 width=8) (actual rows=90 loops=1)
        Recheck Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
        Heap Blocks: exact=3
        ->  Bitmap Index Scan on expenses_branch_id_day_idx  (cost=0.00..13.62 rows=63 width=0) (actual rows=90 loops=1)
              Index Cond: ((branch_id = ANY ($1)) AND (day >= '2026-11-25'::date) AND (day <= '2026-12-24'::date))
```

## Many tills at once

The goal (#14): 200 tills that sync at once for 5 minutes, no error, and p95 under 50 ms on 2 cores. `scripts/load/run.sh` makes a database of its own, starts the release build, opens 100 shops with 2 tills each, and lets every till make a sale of 3 lines and sync it once a second. A real till syncs every 10 seconds, so this is 10 times what 200 tills do. At the end it checks that every sale is in the database once.

**The goal of 5 minutes with safe database settings is not measured yet.** The longest run with `fsync` on, as PostgreSQL is installed, was 3 minutes, on 25 December 2026, on a less busy machine than the first runs (load 1.7 before, 1.7 after, on 2 cores, which also played the 200 tills): 180 seconds, 36,000 syncs, p50 7.0 ms, p95 13.4 ms, p99 21.4 ms, slowest 83.0 ms, no error, 36,000 sales sent and 36,000 in the database; the server took 30% of a core and at most 43 MB, PostgreSQL 77% of a core. A run of the full 300 seconds had `fsync` off, so it does not count for the goal: 60,000 syncs, p50 6.8 ms, p95 12.3 ms, p99 19.5 ms, slowest 69.2 ms, no error, 60,000 sales sent and kept.

**The first runs** were for 60 seconds, on a machine that was also building and testing other branches, and with `fsync`, `synchronous_commit` and `full_page_writes` off, so they say little about a real disk:

The same day, at load 5.3 before, 4.4 after, on 2 cores (Intel Xeon at 2.10 GHz, PostgreSQL 16.16). The script that plays the tills ran on the same 2 cores, so its share is in the times.

| Each till syncs | For | Syncs a second | p50 ms | p95 ms | p99 ms | Slowest ms | Errors | Server | PostgreSQL | Server memory, at most |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| every second | 60 s | 200 | 8.7 | 28.2 | 40.5 | 76.3 | 0 of 12,000 | 24% of a core | 64% of a core | 42 MB |
| every 10 seconds, as a real till | 20 s | 20 | 7.2 | 15.0 | 20.4 | 25.1 | 0 of 400 | 4% | 7% | 60 MB |
| again at once, with no pause | 20 s | 378 | 526.2 | 629.5 | 666.5 | 733.1 | 0 of 7,632 | 32% | 102% | 44 MB |

What this says:

- With a sync a second from each of 200 tills, p95 is under 50 ms, with no error and no sale lost or doubled. 5 minutes with `fsync` on are still to be measured.
- With no pause between syncs p95 is 630 ms, far over 50 ms: 200 calls then always wait for 10 connections. It shows the limit, about 380 syncs a second on this busy machine, or the real pace of some 3,800 tills. Nothing failed there either.
- The work is PostgreSQL's more than the server's.
- The most memory that the server used counts from its start, so the 100 sign-ups are in it. A password hash takes 19 MB while it is made, and at most 4 are made at once.

To repeat it as the goal says, with nothing else running:

```sh
scripts/load/run.sh                  # 300 seconds, 200 tills, a sync a second
scripts/load/run.sh 60 200 10000     # seconds, tills, milliseconds between the syncs of a till
```

It needs `psql`, Node 22 and a `DATABASE_URL` that may create databases, and it fails when a call failed or a sale is missing.

## The accounts list of the platform admin

`admin_pages::a_page_of_5000_accounts_takes_under_100_ms` fills 5,000 accounts and takes the best of 8 times. In the test build, on the same busy machine: the first page 14 ms, those that need attention 29 ms, late ones 17 ms, a name 24 ms, a phone 36 ms, nothing found 8 ms. The query first finds which accounts are on the page and adds up only those. The overview adds up every account and took 549 ms there; it was not part of this work.
