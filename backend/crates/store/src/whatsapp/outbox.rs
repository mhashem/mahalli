use serde_json::Value;
use sqlx::{PgConnection, PgPool};
use time::{Duration, OffsetDateTime};

use super::{LEASE, USEFUL};
use crate::Result;

pub struct NewMessage {
    /// Two with the same key are the same message, and only the first is kept.
    pub key: String,
    pub phone: String,
    pub message: Value,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Waiting {
    pub id: i64,
    pub phone: String,
    pub message: Value,
    /// This one included.
    pub tries: i32,
}

pub(super) async fn add(conn: &mut PgConnection, new: &NewMessage, now: OffsetDateTime) -> Result<()> {
    sqlx::query(
        "insert into whatsapp_outbox (key, phone, message, created_at, next_try_at) values ($1, $2, $3, $4, $4)
         on conflict (key) do nothing",
    )
    .bind(&new.key)
    .bind(&new.phone)
    .bind(&new.message)
    .bind(now)
    .execute(conn)
    .await?;
    Ok(())
}

/// The next one to send, set aside for the caller.
pub async fn take(db: &PgPool, now: OffsetDateTime) -> Result<Option<Waiting>> {
    let taken = sqlx::query_as(
        "update whatsapp_outbox set next_try_at = $2, tries = tries + 1 where id = (
           select id from whatsapp_outbox where next_try_at <= $1 and created_at > $3
           order by next_try_at, id limit 1 for update skip locked
         ) returning id, phone, message, tries",
    )
    .bind(now)
    .bind(now + LEASE)
    .bind(now - USEFUL)
    .fetch_optional(db)
    .await?;
    Ok(taken)
}

pub async fn sent(db: &PgPool, id: i64, now: OffsetDateTime) -> Result<()> {
    sqlx::query(
        "update whatsapp_outbox set next_try_at = null, message = null, sent_at = $2, error = null where id = $1",
    )
    .bind(id)
    .bind(now)
    .execute(db)
    .await?;
    Ok(())
}

/// To be tried again after `wait`, or without one never.
pub async fn failed(
    db: &PgPool,
    id: i64,
    why: &str,
    wait: Option<Duration>,
    now: OffsetDateTime,
) -> Result<()> {
    sqlx::query(
        "update whatsapp_outbox set next_try_at = $2, error = $3,
           message = case when $2::timestamptz is null then null else message end where id = $1",
    )
    .bind(id)
    .bind(wait.map(|wait| now + wait))
    .bind(why)
    .execute(db)
    .await?;
    Ok(())
}
