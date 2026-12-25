-- Fills every branch of an account with made-up days of selling, up to now. The branches should be new: it adds
-- after what is there, but its items, customers and invoice numbers start from the beginning.
--
--   psql "$DATABASE_URL" -v account=<uuid> -v days=30 -v sales=60 -v items=40 -f scripts/seed.sql
--   mahalli rebuild        (it writes events only: reports are empty until then)
--
-- sales: in each branch on each day, with 3 lines each on average. Sellers are the account's own people. There are no
-- closings of the drawer. The same numbers give the same shop, but for ids and the time of the last day.
\set ON_ERROR_STOP on
\timing off
begin;
set local max_parallel_workers_per_gather = 0; -- or the dice fall otherwise each time
set local work_mem = '256MB';
select setseed(0.42) \g /dev/null

create temp table shop on commit drop as
select b.id as branch_id, b.timezone, b.last_seq, coalesce(s.rate, 89500) as rate,
  (now() at time zone b.timezone)::date as today,
  array(select u.id from users u where u.account_id = b.account_id and u.active and (u.role = 'owner'
    or exists (select from user_branches g where g.user_id = u.id and g.branch_id = b.id)) order by u.created_at, u.id)
    as people
from branches b left join shop_state s on s.branch_id = b.id
where b.account_id = :'account';

create temp table goods on commit drop as
select n, 'seed-' || n as id, k.cat, k.price, k.cost, k.name || case when n > 20 then ' ' || (n - 1) / 20 + 1 else '' end as name
from generate_series(1, :items) n join (values
  (1, 'خبز عربي', 'bakery', 75, 60), (2, 'كعك', 'bakery', 50, 30), (3, 'حليب', 'dairy', 180, 140),
  (4, 'لبنة', 'dairy', 350, 270), (5, 'جبنة عكاوي', 'dairy', 620, 500), (6, 'بيض', 'dairy', 450, 380),
  (7, 'مي', 'drinks', 50, 30), (8, 'عصير برتقال', 'drinks', 150, 100), (9, 'قهوة', 'food', 480, 390),
  (10, 'شاي', 'food', 320, 240), (11, 'رز', 'food', 210, 165), (12, 'سكّر', 'food', 130, 100),
  (13, 'زيت', 'food', 560, 470), (14, 'معكرونة', 'food', 110, 75), (15, 'تونا', 'food', 175, 130),
  (16, 'شوكولا', 'food', 100, 65), (17, 'صابون', 'clean', 125, 80), (18, 'مسحوق غسيل', 'clean', 690, 540),
  (19, 'محارم', 'clean', 200, 150), (20, 'بطاريات', 'other', 300, 190)
) k (place, name, cat, price, cost) on k.place = (n - 1) % 20 + 1;

-- Between 8 and 22 by the shop's clock.
create temp table sale on commit drop as
select row_number() over (partition by branch_id order by at) as no, *
from (
  select branch_id, rate, people[1 + floor(random() * cardinality(people))::int] as by_user,
    (today - day + make_interval(secs => floor(28800 + random() * 50400))) at time zone timezone as at,
    case when dice < 0.55 then 'usd' when dice < 0.8 then 'lbp' when dice < 0.88 then 'card' else 'debt' end as pay,
    case when random() < 0.05 then 10 else 0 end as discount, 1 + floor(random() * 30)::int as customer,
    1 + floor(random() * 5)::int as size, random() < 0.01 as refunded, gen_random_uuid()::text as sale_id
  from shop, generate_series(0, :days - 1) day, generate_series(1, :sales) n, lateral (select random() + n * 0 + day * 0) d (dice)
) made
where at <= now();

create temp table basket on commit drop as
select s.branch_id, s.no, l.lines, (l.full_price * (100 - s.discount) + 50) / 100 as total
from sale s cross join lateral (
  select jsonb_agg(jsonb_build_object('itemId', g.id, 'name', g.name, 'qty', p.qty, 'price', g.price, 'cost', g.cost)) as lines,
    sum(p.qty * g.price)::bigint as full_price
  from (
    -- squared, so that some things sell much more than others
    select 1 + floor(power(random(), 2) * :items)::int as item, 1 + floor(power(random(), 3) * 4)::int as qty
    from generate_series(1, s.size)
  ) p join goods g on g.n = p.item
) l;

create temp table planned on commit drop as
with opened as (
  select shop.*, (today - :days + 1 + time '07:00') at time zone timezone as at from shop
), used as (
  select branch_id, l->>'itemId' as id, sum((l->>'qty')::bigint)::bigint as qty
  from basket, jsonb_array_elements(lines) l group by 1, 2
), debt as (
  select s.branch_id, s.customer, date_trunc('week', s.at) + interval '7 days 9 hours' as at, sum(b.total)::bigint as total
  from sale s join basket b using (branch_id, no) where s.pay = 'debt' and not s.refunded group by 1, 2, 3
)
select branch_id, at, 1 as step, people[1] as by_user, jsonb_build_object('type', 'itemSaved', 'item', jsonb_build_object(
    'id', id, 'name', name, 'cat', cat, 'price', price, 'cost', cost, 'min', 5, 'barcode', '')) as body
from opened, goods
union all
-- Enough for all that is sold, and at the end some are nearly gone.
select branch_id, at, 2, people[1], jsonb_build_object('type', 'stockCounted', 'itemId', goods.id,
    'qty', least(1000000, coalesce(used.qty, 0) + floor(random() * 80)::int))
from opened cross join goods left join used using (branch_id, id)
union all
select branch_id, at, 1, people[1], jsonb_build_object('type', 'customerSaved', 'customerId', 'seed-' || c, 'name', 'زبون ' || c)
from opened, generate_series(1, 30) c
union all
select branch_id, at, 3, by_user, jsonb_build_object('type', 'sold', 'saleId', sale_id, 'no', 1000 + no, 'lines', lines,
    'discount', discount, 'total', total, 'rate', rate, 'pay', pay,
    'customerId', case when pay = 'debt' then 'seed-' || customer end,
    'paidU', case when pay = 'usd' then total else 0 end,
    'paidL', case when pay = 'lbp' then (total * rate + 50000) / 100000 * 1000 else 0 end, 'backU', 0, 'backL', 0)
from sale join basket using (branch_id, no)
union all
select branch_id, least(at + interval '10 minutes', now()), 4, by_user, jsonb_build_object('type', 'refunded', 'saleId', sale_id)
from sale where refunded
union all
-- The first three never pay, the others most of it a week later.
select debt.branch_id, debt.at, 5, people[1], jsonb_build_object('type', 'debtPaid', 'customerId', 'seed-' || customer,
    'amount', least(100000000, debt.total::bigint * 8 / 10))
from debt join shop using (branch_id) where customer > 3 and debt.at <= now()
union all
select branch_id, (today - day + time '12:00') at time zone timezone, 6, people[1], jsonb_build_object('type', 'spent',
    'kind', (array['كهربا', 'مولّد', 'توصيل', 'تصليح'])[1 + day % 4], 'amount', 500 + floor(random() * 2500)::int)
from shop, generate_series(1, :days - 1) day;

insert into events (branch_id, seq, id, at, by_user, body)
select branch_id, last_seq + row_number() over (partition by branch_id order by at, step), gen_random_uuid(), at, by_user, body
from planned join shop using (branch_id);

update branches b set last_seq = x.last_seq
from (select branch_id, max(seq) as last_seq from events where branch_id in (select branch_id from shop) group by 1) x
where b.id = x.branch_id;

select count(*) as sales, sum(size) as lines from sale;
commit;
