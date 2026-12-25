use sqlx::PgPool;
use time::{Date, OffsetDateTime};

use super::outbox::{self, NewMessage};
use crate::{Actor, Result};

/// More wait for the next round.
const AT_ONCE: i64 = 100;

#[derive(Debug, sqlx::FromRow)]
pub struct Choice {
    /// `None`: no summary.
    pub hour: Option<i16>,
    /// Whether they wrote to us from the phone they have now. Before that nothing is sent.
    pub wrote: bool,
}

pub async fn choice(db: &PgPool, actor: &Actor) -> Result<Choice> {
    let choice = sqlx::query_as(
        "select (select hour from whatsapp_summaries where user_id = $1) as hour,
           exists (select from whatsapp_people where user_id = $1) as wrote",
    )
    .bind(actor.user_id)
    .fetch_one(db)
    .await?;
    Ok(choice)
}

/// `None` ends it.
pub async fn set_hour(db: &PgPool, actor: &Actor, hour: Option<i16>) -> Result<()> {
    sqlx::query(
        "insert into whatsapp_summaries (user_id, hour) values ($1, $2)
         on conflict (user_id) do update set hour = excluded.hour",
    )
    .bind(actor.user_id)
    .bind(hour)
    .execute(db)
    .await?;
    Ok(())
}

#[derive(Debug, sqlx::FromRow)]
pub struct Due {
    #[sqlx(flatten)]
    pub actor: Actor,
    pub name: String,
    pub phone: String,
    pub hour: i16,
    /// The day it is now for them, by the first of the branches they reach.
    pub day: Date,
}

/// Whose hour has come today and who did not get it yet, of those who wrote to us.
pub async fn due(db: &PgPool, now: OffsetDateTime) -> Result<Vec<Due>> {
    let due = sqlx::query_as(
        "select u.account_id, u.id as user_id, u.role, u.name, u.phone, s.hour, local.now::date as day
         from whatsapp_summaries s join whatsapp_people using (user_id) join users u on u.id = s.user_id
           join accounts a on a.id = u.account_id
           cross join lateral (
             select b.timezone from branches b
             where b.account_id = u.account_id
               and (u.role = 'owner' or exists (
                 select from user_branches g where g.user_id = u.id and g.branch_id = b.id))
             order by b.created_at, b.id limit 1
           ) first
           cross join lateral (select $1::timestamptz at time zone first.timezone as now) local
         where u.role in ('owner', 'manager') and u.active and a.active
           and s.hour <= extract(hour from local.now) and (s.last_day is null or s.last_day < local.now::date)
         order by s.hour, u.id limit $2",
    )
    .bind(now)
    .bind(AT_ONCE)
    .fetch_all(db)
    .await?;
    Ok(due)
}

/// Puts it in the outbox, unless another server did since [`due`].
pub async fn queue(db: &PgPool, due: &Due, message: &NewMessage, now: OffsetDateTime) -> Result<()> {
    let mut tx = db.begin().await?;
    let is_first = sqlx::query(
        "update whatsapp_summaries set last_day = $2 where user_id = $1 and (last_day is null or last_day < $2)",
    )
    .bind(due.actor.user_id)
    .bind(due.day)
    .execute(&mut *tx)
    .await?;
    if is_first.rows_affected() == 1 {
        outbox::add(&mut tx, message, now).await?;
    }
    tx.commit().await?;
    Ok(())
}
