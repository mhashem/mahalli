-- Us: who looks after the accounts, what they cost and what was paid.

create table platform_admins (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  phone text not null unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  password_hash text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Apart from `sessions`, so a token of one door can never open the other.
create table admin_sessions (
  token_hash bytea primary key check (length(token_hash) = 32),
  admin_id uuid not null references platform_admins,
  expires_at timestamptz not null
);
create index on admin_sessions (admin_id);

create table plans (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  base_cents bigint not null check (base_cents >= 0),
  per_branch_cents bigint not null check (per_branch_cents >= 0),
  per_user_cents bigint not null check (per_user_cents >= 0),
  -- A plan that is not active stays with the accounts that have it and is given to no other.
  active boolean not null default true,
  created_at timestamptz not null default now()
);

alter table subscriptions
  add plan_id uuid references plans,
  add discount_pct integer check (discount_pct between 0 and 100),
  add discount_until timestamptz,
  add constraint subscriptions_discount_has_an_end check ((discount_pct is null) = (discount_until is null));

create table payments (
  id uuid primary key,
  account_id uuid not null references accounts,
  by_admin uuid not null references platform_admins,
  amount_cents bigint not null check (amount_cents >= 0),
  months integer not null check (months > 0),
  note text not null,
  at timestamptz not null,
  -- How far this payment carried the account.
  paid_until timestamptz not null
);
create index on payments (account_id, at);

-- The first accounts that pay get a discount for some months. Always one row. It starts with no places, so
-- nothing is given away before we decide the real numbers.
create table launch_offer (
  only_row boolean primary key default true check (only_row),
  places integer not null check (places >= 0),
  discount_pct integer not null check (discount_pct between 0 and 100),
  months integer not null check (months >= 0),
  taken integer not null default 0,
  check (taken between 0 and places)
);
insert into launch_offer (places, discount_pct, months) values (0, 0, 0);

-- A change of ours has no user, and one to a plan has no account.
alter table audit
  alter account_id drop not null,
  add by_admin uuid references platform_admins,
  add constraint audit_by_one_person check (by_user is null or by_admin is null);
