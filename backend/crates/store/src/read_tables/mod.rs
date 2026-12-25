//! The tables that reports read: what the events of a branch add up to.
//!
//! The rules are those of `domain::state` and are not written again in SQL. New events are added to the part of the
//! state they touch: that part is read from the tables, `State` adds the events, and it is written back. Taking back
//! a sale that nothing was built on is quick too. After any other undo the whole list is added up again.
mod load;
mod sales;
mod tally;
mod touched;
mod write;

use std::collections::HashSet;

use mahalli_domain::event::{Body, ShopEvent};
use sqlx::{PgConnection, PgPool};
use uuid::Uuid;

use crate::Result;
use crate::events::{self, Stored};
use tally::Tally;
use touched::Touched;

/// The most events in memory as JSON at once while a branch is added up; fewer when they are large.
const PART: i64 = 5000;

/// Every branch, oldest first.
pub async fn branches(db: &PgPool) -> Result<Vec<Uuid>> {
    let ids = sqlx::query_scalar("select id from branches order by created_at, id")
        .fetch_all(db)
        .await?;
    Ok(ids)
}

/// Makes the read tables of a branch again from its events. Its tills wait meanwhile.
pub async fn rebuild(db: &PgPool, branch_id: Uuid) -> Result<()> {
    let mut tx = db.begin().await?;
    events::lock(&mut tx, branch_id).await?;
    sales::clear(&mut tx, branch_id).await?;
    let tally = add_up_all(&mut tx, branch_id, |_| true).await?;
    let every_sale: Vec<&str> = tally.state.sales.keys().map(String::as_str).collect();
    sales::replace(&mut tx, branch_id, &every_sale, &tally).await?;
    tx.commit().await?;
    Ok(())
}

/// Brings the tables up to date with events that were just added to the list. The branch must be locked.
pub(crate) async fn advance(
    conn: &mut PgConnection,
    branch_id: Uuid,
    new: &[(i64, &ShopEvent)],
) -> Result<()> {
    let undone: HashSet<Uuid> = new.iter().filter_map(|(_, e)| target(e)).collect();
    let old = taken_back(conn, branch_id, new, &undone).await?;
    let mut touched = Touched::default();
    old.iter().for_each(|(_, event)| touched.add(&event.body));
    new.iter().for_each(|(_, event)| touched.add(&event.body));

    let tally = if built_upon(conn, branch_id, &old).await? {
        add_up_all(conn, branch_id, |sale_id| touched.sales.contains(sale_id)).await?
    } else {
        let mut tally = load::load(conn, branch_id, &mut touched).await?;
        old.iter().for_each(|(_, event)| tally.take_out(event));
        for (seq, event) in new {
            tally.add(*seq, event, undone.contains(&event.id));
        }
        write::remove_moves(conn, branch_id, &old).await?;
        write::write(conn, branch_id, &tally, &touched).await?;
        tally
    };
    let named: Vec<&str> = touched.sales.iter().map(String::as_str).collect();
    sales::replace(conn, branch_id, &named, &tally).await
}

const fn target(event: &ShopEvent) -> Option<Uuid> {
    match event.body {
        Body::Undone { event_id } => Some(event_id),
        _ => None,
    }
}

/// The events from before `new` that stop counting now.
async fn taken_back(
    conn: &mut PgConnection,
    branch_id: Uuid,
    new: &[(i64, &ShopEvent)],
    undone: &HashSet<Uuid>,
) -> Result<Vec<(i64, ShopEvent)>> {
    let Some((first, _)) = new.first().filter(|_| !undone.is_empty()) else {
        return Ok(Vec::new());
    };
    let old: Vec<Stored> = sqlx::query_as(
        "select seq, id, (extract(epoch from at) * 1000)::bigint as at, by_user, body from events e
         where branch_id = $1 and id = any($2) and seq < $3 and type <> 'undone' and not exists (
           select from events u where u.branch_id = $1 and u.type = 'undone'
             and (u.body->>'eventId')::uuid = e.id and u.seq < $3
         )",
    )
    .bind(branch_id)
    .bind(undone.iter().copied().collect::<Vec<_>>())
    .bind(first)
    .fetch_all(conn)
    .await?;
    Ok(old.into_iter().map(|e| (e.seq, e.into_event())).collect())
}

/// Whether what these events did can no longer just be taken off: they are not sales, or something after one had to
/// do with the same sale, or with a count, customer or drawer in a way that depends on the order. A saved or removed
/// item does not matter by itself: it has a count again only after one of the others.
async fn built_upon(conn: &mut PgConnection, branch_id: Uuid, old: &[(i64, ShopEvent)]) -> Result<bool> {
    let Some(first) = old.iter().map(|(seq, _)| *seq).min() else {
        return Ok(false);
    };
    if !old.iter().all(|(_, e)| matches!(e.body, Body::Sold(_))) {
        return Ok(true);
    }
    let found = sqlx::query_scalar(
        "select exists (
           select from events sale join events later on later.branch_id = $1 and later.seq > sale.seq
             and later.seq > $3
           where sale.branch_id = $1 and sale.seq = any($2) and (
             later.type in ('stockCounted', 'stockReceived', 'customerSaved', 'shiftClosed', 'branchOpened')
             or later.type in ('sold', 'refunded') and later.body->>'saleId' = sale.body->>'saleId'
           )
         )",
    )
    .bind(branch_id)
    .bind(old.iter().map(|(seq, _)| *seq).collect::<Vec<_>>())
    .bind(first)
    // Planned with its numbers each time: a plan for any number reads the whole table, and `first` lets this one use
    // the index.
    .persistent(false)
    .fetch_one(conn)
    .await?;
    Ok(found)
}

/// Adds up the whole list and writes everything but the sales. Of a sale that will not be written it keeps only what
/// a refund needs: a branch can have very many.
async fn add_up_all(
    conn: &mut PgConnection,
    branch_id: Uuid,
    will_write: impl Fn(&str) -> bool,
) -> Result<Tally> {
    let undone = sqlx::query_scalar(
        "select (body->>'eventId')::uuid from events where branch_id = $1 and type = 'undone'",
    )
    .bind(branch_id)
    .fetch_all(&mut *conn)
    .await?;
    let undone: HashSet<Uuid> = undone.into_iter().collect();
    let mut tally = Tally::default();
    let mut last = 0;
    loop {
        let part = part_after(conn, branch_id, last).await?;
        let Some(end) = part.last().map(|e| e.seq) else {
            break;
        };
        last = end;
        for stored in part {
            let (seq, event) = (stored.seq, stored.into_event());
            tally.add(seq, &event, undone.contains(&event.id));
            if let Body::Sold(sold) = &event.body
                && !will_write(&sold.sale_id)
            {
                tally.forget_names(&sold.sale_id);
            }
        }
    }
    write::clear(conn, branch_id).await?;
    write::write(conn, branch_id, &tally, &Touched::default()).await?;
    Ok(tally)
}

async fn part_after(conn: &mut PgConnection, branch_id: Uuid, seq: i64) -> Result<Vec<Stored>> {
    let Some((end, _)) = events::end_of_part(conn, branch_id, seq, PART).await? else {
        return Ok(Vec::new());
    };
    let part = sqlx::query_as(
        "select seq, id, (extract(epoch from at) * 1000)::bigint as at, by_user, body
         from events where branch_id = $1 and seq > $2 and seq <= $3 order by seq",
    )
    .bind(branch_id)
    .bind(seq)
    .bind(end)
    .fetch_all(conn)
    .await?;
    Ok(part)
}
