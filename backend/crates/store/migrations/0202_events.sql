-- Everything that happened in a branch, in order. Rows are never changed or deleted.
create table events (
  branch_id uuid not null references branches,
  seq bigint not null check (seq > 0),
  id uuid not null,
  -- Read from the body, so the two can never disagree.
  type text generated always as (body->>'type') stored,
  at timestamptz not null,
  by_user uuid not null references users,
  -- Null for events the server made.
  device_id uuid references devices,
  body jsonb not null check (body->>'type' is not null),
  primary key (branch_id, seq),
  unique (branch_id, id)
);
