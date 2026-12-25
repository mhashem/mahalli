//! The list of what happened in each branch.
use mahalli_domain::event::{Body, ShopEvent};
use serde_json::value::RawValue;
use sqlx::types::Json;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{Error, Result, read_tables};

/// Bytes of events in memory at once, give or take one event. An event can be 600 KB.
pub(crate) const MOST_BYTES: i64 = 4_000_000;

/// An event as it is stored.
#[derive(sqlx::FromRow)]
pub(crate) struct Stored {
    pub seq: i64,
    id: Uuid,
    at: i64,
    by_user: Uuid,
    #[sqlx(json)]
    body: Body,
}

impl Stored {
    pub fn into_event(self) -> ShopEvent {
        ShopEvent {
            id: self.id,
            at: self.at,
            by: self.by_user,
            body: self.body,
        }
    }
}

/// An event for a till: its place in the list, and the JSON that a till sent.
pub struct Numbered {
    pub seq: i64,
    /// Which storing of the event this is.
    pub mark: Uuid,
    pub event: Box<RawValue>,
}

/// Events in their order.
pub struct Page {
    pub events: Vec<Numbered>,
    /// Whether there are others after these.
    pub more: bool,
}

/// Adds events that the server makes itself, in the given order.
pub async fn append(
    conn: &mut PgConnection,
    branch_id: Uuid,
    by: Uuid,
    at: OffsetDateTime,
    bodies: Vec<Body>,
) -> Result<()> {
    let at = at.unix_timestamp() * 1000 + i64::from(at.millisecond());
    let events: Vec<ShopEvent> = bodies
        .into_iter()
        .map(|body| ShopEvent {
            id: Uuid::new_v4(),
            at,
            by,
            body,
        })
        .collect();
    let last_seq = lock(conn, branch_id).await?;
    add(conn, branch_id, last_seq, None, &events).await
}

/// Holds the branch until the transaction ends and gives the number of its latest event. So two writers never share
/// a `seq`, a rollback leaves no gap, and a reader never sees an event before the ones that come earlier.
pub(crate) async fn lock(conn: &mut PgConnection, branch_id: Uuid) -> Result<i64> {
    sqlx::query_scalar("select last_seq from branches where id = $1 for no key update")
        .bind(branch_id)
        .fetch_optional(conn)
        .await?
        .ok_or(Error::NotFound)
}

/// [`lock`] for a call that someone waits for. It stops with `Busy` after 2 seconds, because each call that waits
/// holds one of the few connections that every shop shares.
pub(crate) async fn lock_soon(conn: &mut PgConnection, branch_id: Uuid) -> Result<i64> {
    sqlx::query("set local lock_timeout = '2s'")
        .execute(&mut *conn)
        .await?;
    lock(conn, branch_id).await
}

/// Adds new events after `last_seq`, and brings the read tables up to date. The branch must be locked.
pub(crate) async fn add(
    conn: &mut PgConnection,
    branch_id: Uuid,
    last_seq: i64,
    device_id: Option<Uuid>,
    events: &[ShopEvent],
) -> Result<()> {
    if events.is_empty() {
        return Ok(());
    }
    sqlx::query(
        "with added as (
           insert into events (branch_id, seq, id, at, by_user, device_id, body)
           select $1, $2 + nth, id, to_timestamp(at / 1000.0), by_user, $3, body
           from unnest($4::uuid[], $5::bigint[], $6::uuid[], $7::jsonb[]) with ordinality
             as new (id, at, by_user, body, nth)
         )
         update branches set last_seq = $2 + cardinality($4) where id = $1",
    )
    .bind(branch_id)
    .bind(last_seq)
    .bind(device_id)
    .bind(events.iter().map(|e| e.id).collect::<Vec<_>>())
    .bind(events.iter().map(|e| e.at).collect::<Vec<_>>())
    .bind(events.iter().map(|e| e.by).collect::<Vec<_>>())
    .bind(events.iter().map(|e| Json(&e.body)).collect::<Vec<_>>())
    .execute(&mut *conn)
    .await?;
    let numbered: Vec<_> = (last_seq + 1..).zip(events).collect();
    read_tables::advance(conn, branch_id, &numbered).await
}

/// The events after the one numbered `after`: up to `limit`, and fewer when they are large.
pub async fn page(db: &PgPool, branch_id: Uuid, after: i64, limit: i64) -> Result<Page> {
    let mut conn = db.acquire().await?;
    let Some((end, more)) = end_of_part(&mut conn, branch_id, after, limit).await? else {
        return Ok(Page {
            events: Vec::new(),
            more: false,
        });
    };
    let rows: Vec<(i64, Uuid, Json<Box<RawValue>>)> = sqlx::query_as(
        "select seq, mark, body || jsonb_build_object(
           'id', id, 'by', by_user, 'at', (extract(epoch from at) * 1000)::bigint)
         from events where branch_id = $1 and seq > $2 and seq <= $3 order by seq",
    )
    .bind(branch_id)
    .bind(after)
    .bind(end)
    .fetch_all(&mut *conn)
    .await?;
    let events = rows.into_iter().map(|(seq, mark, event)| Numbered {
        seq,
        mark,
        event: event.0,
    });
    Ok(Page {
        events: events.collect(),
        more,
    })
}

/// The number of the last event to read together with those after `after`, and whether others follow. None when
/// nothing is after it. There is always at least one event in a part, however large.
pub(crate) async fn end_of_part(
    conn: &mut PgConnection,
    branch_id: Uuid,
    after: i64,
    limit: i64,
) -> Result<Option<(i64, bool)>> {
    let end = sqlx::query_as(
        "select seq, seq < (select last_seq from branches where id = $1)
         from (
           select seq, sum(size) over (order by seq rows unbounded preceding) - size as before
           from (
             select seq, octet_length(body::text) as size from events
             where branch_id = $1 and seq > $2 order by seq limit $3
           ) next
         ) part
         where before < $4 order by seq desc limit 1",
    )
    .bind(branch_id)
    .bind(after)
    .bind(limit)
    .bind(MOST_BYTES)
    .fetch_optional(conn)
    .await?;
    Ok(end)
}

/// Whether the row at `seq` of the branch's list is the one with this mark.
pub(crate) async fn is_at(conn: &mut PgConnection, branch_id: Uuid, seq: i64, mark: Uuid) -> Result<bool> {
    let found = sqlx::query_scalar(
        "select exists (select from events where branch_id = $1 and seq = $2 and mark = $3)",
    )
    .bind(branch_id)
    .bind(seq)
    .bind(mark)
    .fetch_one(conn)
    .await?;
    Ok(found)
}

/// The latest `itemSaved` of every item the branch still has, in the order they were saved.
pub(crate) async fn saved_items(conn: &mut PgConnection, branch_id: Uuid) -> Result<Vec<Body>> {
    let items: Vec<Json<Body>> = sqlx::query_scalar(
        "with latest as (
           select distinct on (coalesce(body->'item'->>'id', body->>'itemId')) seq, type, body
           from events e
           where branch_id = $1 and type in ('itemSaved', 'itemRemoved')
             and not exists (
               select from events u
               where u.branch_id = $1 and u.type = 'undone' and (u.body->>'eventId')::uuid = e.id
             )
           order by coalesce(body->'item'->>'id', body->>'itemId'), seq desc
         )
         select body from latest where type = 'itemSaved' order by seq",
    )
    .bind(branch_id)
    .fetch_all(conn)
    .await?;
    Ok(items.into_iter().map(|item| item.0).collect())
}
