-- A till can be offline while its log is newer than our backup, and then sends sales by people we no longer know.
-- A sale is never refused for that. What is shown of `by_user` must be looked up within the branch's own account.
alter table events drop constraint events_by_user_fkey;

-- Random for each time an event is stored. After a backup is put back the same event can land on the same `seq` again;
-- only this shows a till that the list is not the one it pulled.
alter table events add column mark uuid not null default gen_random_uuid();

-- Bytes of the event as text, to read a part of the list that fits in memory without opening every event for it.
alter table events add column size integer not null generated always as (octet_length(body::text)) stored;

-- Finds what was taken back.
create index events_undone on events (branch_id, ((body->>'eventId')::uuid)) where type = 'undone';

-- What the events of a branch add up to (domain::state), for reports. Only store::read_tables writes these, in the
-- transaction that adds the events, and `mahalli rebuild` makes them again. `seq` is the event a row comes from; for
-- items, customers and suppliers the one that put it in the list.

create table shop_state (
  branch_id uuid primary key references branches,
  shop text,
  rate bigint not null,
  print boolean not null,
  cashier_discount boolean not null,
  blind_count boolean not null,
  -- The drawer since the last closing: cents and lira.
  open_u bigint not null,
  open_l bigint not null,
  sales_u bigint not null,
  sales_l bigint not null,
  debts bigint not null,
  out bigint not null,
  last_no bigint not null
);

create table items (
  branch_id uuid not null references branches,
  id text not null,
  seq bigint not null,
  name text not null,
  cat text not null,
  price bigint not null,
  cost bigint not null,
  min bigint not null,
  barcode text not null,
  -- Null: never counted.
  stock bigint,
  primary key (branch_id, id)
);

create table customers (
  branch_id uuid not null references branches,
  id text not null,
  seq bigint not null,
  name text not null,
  balance bigint not null,
  primary key (branch_id, id)
);

create table customer_moves (
  branch_id uuid not null,
  seq bigint not null,
  customer_id text not null,
  text text not null,
  amount bigint not null,
  at timestamptz not null,
  primary key (branch_id, seq),
  foreign key (branch_id, customer_id) references customers (branch_id, id) deferrable initially deferred
);
create index on customer_moves (branch_id, customer_id, seq);

create table suppliers (
  branch_id uuid not null references branches,
  name text not null,
  seq bigint not null,
  owed bigint not null,
  primary key (branch_id, name)
);

-- `day` and `hour` are always those of the branch's time zone.
create table expenses (
  branch_id uuid not null references branches,
  seq bigint not null,
  at timestamptz not null,
  day date not null,
  by_user uuid not null,
  kind text not null,
  amount bigint not null,
  primary key (branch_id, seq)
);
create index on expenses (branch_id, day);

create table shifts (
  branch_id uuid not null references branches,
  seq bigint not null,
  at timestamptz not null,
  day date not null,
  by_user uuid not null,
  expected_u bigint not null,
  expected_l bigint not null,
  counted_u bigint not null,
  counted_l bigint not null,
  primary key (branch_id, seq)
);

create table sales (
  branch_id uuid not null references branches,
  seq bigint not null,
  sale_id text not null,
  at timestamptz not null,
  day date not null,
  hour smallint not null,
  by_user uuid not null,
  no bigint not null,
  total bigint not null,
  -- What the shop paid for what is in it.
  cost bigint not null,
  discount bigint not null,
  rate bigint not null,
  pay text not null,
  customer_id text,
  paid_u bigint not null,
  paid_l bigint not null,
  back_u bigint not null,
  back_l bigint not null,
  refunded boolean not null,
  primary key (branch_id, seq),
  unique (branch_id, sale_id)
);
-- Invoices of some days, newest first.
create index on sales (branch_id, day, at, seq);

create table sale_lines (
  branch_id uuid not null,
  seq bigint not null,
  n integer not null,
  item_id text not null,
  name text not null,
  qty bigint not null,
  price bigint not null,
  cost bigint not null,
  -- After the discount. The lines of a sale add up to its total.
  amount bigint not null,
  primary key (branch_id, seq, n),
  foreign key (branch_id, seq) references sales on delete cascade
);

-- Sums of the sales that count (not refunded), so a report reads some rows a day and never the sales themselves.
create table day_sales (
  branch_id uuid not null references branches,
  day date not null,
  hour smallint not null,
  pay text not null,
  by_user uuid not null,
  count bigint not null,
  sales bigint not null,
  -- Of any size: the costs of a day of the largest sales do not fit in a bigint.
  cost numeric not null,
  primary key (branch_id, day, hour, pay, by_user)
);

-- The same by what was sold. `count` is lines; `sales` is after the discount.
create table day_items (
  branch_id uuid not null references branches,
  day date not null,
  item_id text not null,
  name text not null,
  count bigint not null,
  qty bigint not null,
  sales bigint not null,
  cost numeric not null,
  primary key (branch_id, day, item_id, name)
);
