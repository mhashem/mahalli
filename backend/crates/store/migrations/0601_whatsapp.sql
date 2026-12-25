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

-- Owners and managers who wrote to us from the phone they have now. Nobody checks at sign-up whose phone it is, so only
-- they get the summary. It also counts what each asked in the hour that began at hour_began.
create table whatsapp_people (
  user_id uuid primary key references users,
  wrote_at timestamptz not null,
  hour_began timestamptz not null,
  asked integer not null
);

-- A new phone has not written yet, whichever way it came to be there.
create function forget_whatsapp_person() returns trigger language plpgsql as $$
begin
  delete from whatsapp_people where user_id = new.id;
  return null;
end $$;
create trigger forget_whatsapp_person after update of phone on users
  for each row when (old.phone is distinct from new.phone) execute function forget_whatsapp_person();
