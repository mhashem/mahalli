-- Debts, expenses and suppliers paid in lira, and cash that the owner takes out (#28). The columns without a letter
-- stay the dollars; the release before works on with these at 0.
alter table shop_state
  add column debts_l bigint not null default 0,
  add column out_l bigint not null default 0,
  add column taken_u bigint not null default 0,
  add column taken_l bigint not null default 0;

alter table shifts
  add column taken_u bigint not null default 0,
  add column taken_l bigint not null default 0;

create table cash_taken (
  branch_id uuid not null references branches,
  seq bigint not null,
  at timestamptz not null,
  day date not null,
  by_user uuid not null,
  u bigint not null,
  l bigint not null,
  note text not null,
  rate bigint not null,
  primary key (branch_id, seq)
);
create index on cash_taken (branch_id, day);
