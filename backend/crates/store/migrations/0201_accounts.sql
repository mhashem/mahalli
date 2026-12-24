-- Accounts, their branches and people, and the ways in: sessions for the portal, devices for the tills.

create table accounts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) between 1 and 80),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table branches (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts,
  name text not null check (length(trim(name)) between 1 and 80),
  area text not null check (length(area) <= 80),
  active boolean not null default true,
  timezone text not null default 'Asia/Beirut',
  -- The number of the branch's latest event. Adding events locks this row, so numbers have no gaps.
  last_seq bigint not null default 0,
  created_at timestamptz not null default now(),
  unique (id, account_id)
);
create index on branches (account_id);

create table users (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references accounts,
  name text not null check (length(trim(name)) between 1 and 80),
  role text not null check (role in ('owner', 'manager', 'cashier')),
  phone text unique check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  password_hash text,
  pin_salt bytea,
  pin_hash bytea,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (id, account_id),
  constraint users_pin_check check (
    (pin_salt is null and pin_hash is null)
    or (pin_salt is not null and pin_hash is not null and length(pin_salt) = 16 and length(pin_hash) = 32)
  ),
  constraint users_portal_needs_password check (
    role = 'cashier' or (phone is not null and password_hash is not null)
  ),
  constraint users_cashier_has_pin_only check (
    role <> 'cashier' or (pin_hash is not null and password_hash is null)
  )
);
create index on users (account_id);

-- Which branches a manager or cashier may work in. Owners reach every branch and have no rows here.
-- The account is part of both keys, so a user can never be given a branch of another account.
create table user_branches (
  user_id uuid not null,
  branch_id uuid not null,
  account_id uuid not null,
  primary key (user_id, branch_id),
  foreign key (user_id, account_id) references users (id, account_id),
  foreign key (branch_id, account_id) references branches (id, account_id)
);
create index on user_branches (branch_id);

-- token_hash is the SHA-256 of a random token that only the browser has.
create table sessions (
  token_hash bytea primary key check (length(token_hash) = 32),
  user_id uuid not null references users,
  expires_at timestamptz not null
);
create index on sessions (user_id);
create index on sessions (expires_at);

create table devices (
  id uuid primary key default gen_random_uuid(),
  branch_id uuid not null references branches,
  name text not null check (length(trim(name)) between 1 and 80),
  number integer not null check (number > 0),
  token_hash bytea not null unique check (length(token_hash) = 32),
  -- What the till said about itself at its last sync.
  last_seen_at timestamptz,
  pending integer not null default 0 check (pending >= 0),
  version text check (length(version) <= 40),
  revoked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (branch_id, number)
);

-- Failed sign-ins of the last minutes, by phone and by address. Old rows are deleted as new ones come.
create table login_attempts (
  id bigint generated always as identity primary key,
  key text not null,
  at timestamptz not null
);
create index on login_attempts (key, at);
create index on login_attempts (at);

-- Limits that are ours to change without a release. Always one row.
create table platform_settings (
  only_row boolean primary key default true check (only_row),
  trial_days integer not null check (trial_days >= 0)
);
insert into platform_settings (trial_days) values (14);

create table subscriptions (
  account_id uuid primary key references accounts,
  trial_ends timestamptz not null,
  paid_until timestamptz
);

-- Who changed what. Holds the names of changed fields, never a secret.
create table audit (
  id bigint generated always as identity primary key,
  account_id uuid not null references accounts,
  by_user uuid references users,
  action text not null,
  target uuid not null,
  details jsonb not null default '{}',
  at timestamptz not null default now()
);
create index on audit (account_id, id);
