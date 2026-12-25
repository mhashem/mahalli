-- What came from WhatsApp and what goes to it. Both are lists that any server takes work from: a row waits until
-- next_try_at, and one that is done has none. What people wrote and what we answered is emptied when it is done.

create table whatsapp_inbox (
  -- Meta's id of the message, which keeps out the same one coming again.
  id text primary key check (length(id) between 1 and 200),
  phone text not null,
  body text not null,
  received_at timestamptz not null,
  next_try_at timestamptz
);
create index on whatsapp_inbox (next_try_at) where next_try_at is not null;
create index on whatsapp_inbox (received_at);

create table whatsapp_outbox (
  id bigint generated always as identity primary key,
  -- Says what the message is for, so that one thing is never said twice.
  key text not null unique,
  phone text not null,
  message jsonb,
  -- Whose numbers are in it and of which branches, or nobody's. It is not sent to someone who lost one of them since.
  user_id uuid references users,
  branches uuid[] not null default '{}',
  created_at timestamptz not null,
  tries integer not null default 0,
  -- Tries that Meta may have taken without our hearing of it. After two there is no other: at most one repeat.
  unclear smallint not null default 0,
  next_try_at timestamptz,
  sent_at timestamptz,
  -- Why the last try did not work.
  error text,
  check (next_try_at is null or message is not null)
);
create index on whatsapp_outbox (next_try_at) where next_try_at is not null;
create index on whatsapp_outbox (created_at);

-- Who gets the daily summary, and at which hour of their shop's day. Without a row or an hour: nobody asked for it.
create table whatsapp_summaries (
  user_id uuid primary key references users,
  hour smallint check (hour between 0 and 23),
  -- The last day it went out, in the shop's time zone.
  last_day date
);
