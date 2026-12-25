use sqlx::PgPool;
use time::OffsetDateTime;

use super::outbox::{self, NewMessage};
use super::{LEASE, USEFUL};
use crate::Result;

#[derive(Debug, sqlx::FromRow)]
pub struct Received {
    pub id: String,
    pub phone: String,
    pub body: String,
}

/// Keeps what is new of these.
pub async fn add(db: &PgPool, messages: &[Received], now: OffsetDateTime) -> Result<()> {
    let column = |of: fn(&Received) -> &str| messages.iter().map(|x| of(x).to_owned()).collect::<Vec<_>>();
    sqlx::query(
        "insert into whatsapp_inbox (id, phone, body, received_at, next_try_at)
         select id, phone, body, $4, $4 from unnest($1::text[], $2::text[], $3::text[]) as x (id, phone, body)
         on conflict (id) do nothing",
    )
    .bind(column(|x| &x.id))
    .bind(column(|x| &x.phone))
    .bind(column(|x| &x.body))
    .bind(now)
    .execute(db)
    .await?;
    Ok(())
}

/// The next one to answer, set aside for the caller.
pub async fn take(db: &PgPool, now: OffsetDateTime) -> Result<Option<Received>> {
    let taken = sqlx::query_as(
        "update whatsapp_inbox set next_try_at = $2 where id = (
           select id from whatsapp_inbox where next_try_at <= $1 and received_at > $3
           order by next_try_at, received_at limit 1 for update skip locked
         ) returning id, phone, body",
    )
    .bind(now)
    .bind(now + LEASE)
    .bind(now - USEFUL)
    .fetch_optional(db)
    .await?;
    Ok(taken)
}

/// Writes the answer in the outbox, unless the same was said already, and is done with the question.
pub async fn answer(db: &PgPool, id: &str, answer: &NewMessage, now: OffsetDateTime) -> Result<()> {
    let mut tx = db.begin().await?;
    outbox::add(&mut tx, answer, now).await?;
    sqlx::query("update whatsapp_inbox set next_try_at = null, body = '' where id = $1")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    tx.commit().await?;
    Ok(())
}
