//! Questions that came over WhatsApp (`inbox`), what goes out (`outbox`) and who gets the daily summary.
//!
//! Several servers may work on the lists at once. Taking a row sets it aside for [`LEASE`] in one short statement, so
//! no transaction is open while Meta is slow, and a server that dies leaves its row to the next.
pub mod inbox;
pub mod outbox;
pub mod summaries;

use sqlx::PgPool;
use time::{Duration, OffsetDateTime};

use crate::{Actor, Result};

/// Longer than one message can take.
const LEASE: Duration = Duration::minutes(1);
/// Meta takes an answer only this long after the question, and an old number helps nobody.
const USEFUL: Duration = Duration::hours(24);
/// Longer than Meta goes on sending the same message again.
const KEPT: Duration = Duration::days(30);

/// An owner or manager who wrote to us.
#[derive(Debug, sqlx::FromRow)]
pub struct Writer {
    #[sqlx(flatten)]
    pub actor: Actor,
    /// How many messages in this hour, with this one. The hour begins with the first.
    pub asked: i32,
    pub hour_began: OffsetDateTime,
}

/// Notes that this phone wrote, if it is an owner's or manager's. Whoever could not use the portal now is nobody here
/// either. The user is held meanwhile, so a change of the phone comes before this or forgets it.
pub async fn wrote(db: &PgPool, phone: &str, now: OffsetDateTime) -> Result<Option<Writer>> {
    let writer = sqlx::query_as(
        "with who as (
           select u.account_id, u.id as user_id, u.role from users u join accounts a on a.id = u.account_id
           where u.phone = $1 and u.role in ('owner', 'manager') and u.active and a.active
           for share of u
         ), noted as (
           insert into whatsapp_people as p (user_id, wrote_at, hour_began, asked)
           select user_id, $2, $2, 1 from who
           on conflict (user_id) do update set wrote_at = $2,
             asked = case when p.hour_began > $3 then p.asked + 1 else 1 end,
             hour_began = case when p.hour_began > $3 then p.hour_began else $2 end
           returning asked, hour_began
         ) select * from who cross join noted",
    )
    .bind(phone)
    .bind(now)
    .bind(now - Duration::hours(1))
    .fetch_optional(db)
    .await?;
    Ok(writer)
}

/// Empties what waited too long, and deletes what is old. Gives back how many messages were never sent.
pub async fn tidy(db: &PgPool, now: OffsetDateTime) -> Result<u64> {
    sqlx::query(
        "update whatsapp_inbox set next_try_at = null, body = ''
         where next_try_at is not null and received_at <= $1",
    )
    .bind(now - USEFUL)
    .execute(db)
    .await?;
    let given_up = sqlx::query(
        "update whatsapp_outbox set next_try_at = null, message = null
         where next_try_at is not null and created_at <= $1",
    )
    .bind(now - USEFUL)
    .execute(db)
    .await?;
    for old in [
        "delete from whatsapp_inbox where received_at <= $1",
        "delete from whatsapp_outbox where created_at <= $1",
    ] {
        sqlx::query(old).bind(now - KEPT).execute(db).await?;
    }
    Ok(given_up.rows_affected())
}
