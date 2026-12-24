//! The list of what happened in each branch.
use serde_json::Value;
use sqlx::PgConnection;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::Result;

/// Adds events that the server makes itself, in the given order. The branch row stays locked until the
/// transaction ends, so two writers never share a `seq` and a rollback leaves no gap.
pub async fn append(
    conn: &mut PgConnection,
    branch_id: Uuid,
    by: Uuid,
    at: OffsetDateTime,
    bodies: &[Value],
) -> Result<()> {
    sqlx::query(
        "with branch as (
           update branches set last_seq = last_seq + cardinality($4::jsonb[]) where id = $1
           returning last_seq - cardinality($4::jsonb[]) as before
         )
         insert into events (branch_id, seq, id, at, by_user, body)
         select $1, branch.before + new.nth, gen_random_uuid(), $3, $2, new.body
         from branch, unnest($4::jsonb[]) with ordinality as new (body, nth)",
    )
    .bind(branch_id)
    .bind(by)
    .bind(at)
    .bind(bodies)
    .execute(conn)
    .await?;
    Ok(())
}

/// The latest `itemSaved` of every item the branch still has, in the order they were saved.
pub(crate) async fn saved_items(conn: &mut PgConnection, branch_id: Uuid) -> Result<Vec<Value>> {
    let items = sqlx::query_scalar(
        "with latest as (
           select distinct on (coalesce(body->'item'->>'id', body->>'itemId')) seq, type, body
           from events e
           where branch_id = $1 and type in ('itemSaved', 'itemRemoved')
             and not exists (
               select from events u
               where u.branch_id = $1 and u.type = 'undone' and u.body->>'eventId' = e.id::text
             )
           order by coalesce(body->'item'->>'id', body->>'itemId'), seq desc
         )
         select body from latest where type = 'itemSaved' order by seq",
    )
    .bind(branch_id)
    .fetch_all(conn)
    .await?;
    Ok(items)
}
