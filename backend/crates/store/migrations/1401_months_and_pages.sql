-- The day of the month that the paid months began on. Without it a month from 31 January to 28 February would make every
-- later month end on the 28th. Null: from before this, or nothing was paid yet; then the day of `paid_until` counts.
alter table subscriptions add paid_day smallint check (paid_day between 1 and 31);

-- The accounts list, newest first: a page reads its own rows and no others.
create index accounts_newest on accounts (created_at desc, id desc);
