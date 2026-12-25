use serde_json::Value;
use sqlx::{PgConnection, PgPool};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use super::{LEASE, USEFUL};
use crate::{Actor, Result, branches};

/// How often one message may go out without our knowing whether Meta took it.
const MOST_UNCLEAR: i16 = 2;

/// Who may read a message: this user, as long as they reach these branches.
#[derive(Default)]
pub struct Reader {
    user_id: Option<Uuid>,
    branches: Vec<Uuid>,
}

impl Reader {
    /// For a line that holds nothing of a shop.
    pub fn anyone() -> Self {
        Self::default()
    }

    /// Look before the numbers are read, so that a branch lost in between counts as lost.
    pub async fn of(db: &PgPool, actor: &Actor) -> Result<Self> {
        let reached = branches::list(db, actor).await?;
        Ok(Self {
            user_id: Some(actor.user_id),
            branches: reached.iter().map(|b| b.id).collect(),
        })
    }
}

pub struct NewMessage {
    /// Two with the same key are the same message, and only the first is kept.
    pub key: String,
    pub phone: String,
    pub reader: Reader,
    pub message: Value,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Waiting {
    pub id: i64,
    pub phone: String,
    pub message: Value,
    /// This one included.
    pub tries: i32,
    /// Whether whoever it is for may still see what is in it.
    pub is_theirs: bool,
}

/// What became of a try that did not work.
pub enum Failed {
    /// Meta did not take it. To be tried again after this long, or without one never.
    NotTaken(Option<Duration>),
    /// Nobody knows.
    Unclear(Duration),
}

pub(super) async fn add(conn: &mut PgConnection, new: &NewMessage, now: OffsetDateTime) -> Result<()> {
    sqlx::query(
        "insert into whatsapp_outbox (key, phone, message, created_at, next_try_at, user_id, branches)
         values ($1, $2, $3, $4, $4, $5, $6)
         on conflict (key) do nothing",
    )
    .bind(&new.key)
    .bind(&new.phone)
    .bind(&new.message)
    .bind(now)
    .bind(new.reader.user_id)
    .bind(&new.reader.branches)
    .execute(conn)
    .await?;
    Ok(())
}

/// The next one to send, set aside for the caller. It counts as unclear until the caller says what became of it, so one
/// whose server died does too.
pub async fn take(db: &PgPool, now: OffsetDateTime) -> Result<Option<Waiting>> {
    let taken = sqlx::query_as(
        "update whatsapp_outbox o set next_try_at = $2, tries = tries + 1, unclear = unclear + 1 where id = (
           select id from whatsapp_outbox where next_try_at <= $1 and created_at > $3 and unclear < $4
           order by next_try_at, id limit 1 for update skip locked
         ) returning id, phone, message, tries, user_id is null or exists (
           select from users u join accounts a on a.id = u.account_id
           where u.id = o.user_id and u.phone = o.phone and u.active and a.active
             and (u.role = 'owner' or u.role = 'manager' and o.branches <@ array(
               select g.branch_id from user_branches g where g.user_id = u.id))
         ) as is_theirs",
    )
    .bind(now)
    .bind(now + LEASE)
    .bind(now - USEFUL)
    .bind(MOST_UNCLEAR)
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

pub async fn failed(db: &PgPool, id: i64, why: &str, how: Failed, now: OffsetDateTime) -> Result<()> {
    let (wait, is_unclear) = match how {
        Failed::NotTaken(wait) => (wait, false),
        Failed::Unclear(wait) => (Some(wait), true),
    };
    sqlx::query(
        "update whatsapp_outbox o set error = $3, unclear = o.unclear - 1 + $4::int, next_try_at = next.at,
           message = case when next.at is null then null else message end
         from (select case when $4::int = 0 or unclear < $5 then $2::timestamptz end as at
               from whatsapp_outbox where id = $1) next where id = $1",
    )
    .bind(id)
    .bind(wait.map(|wait| now + wait))
    .bind(why)
    .bind(i32::from(is_unclear))
    .bind(MOST_UNCLEAR)
    .execute(db)
    .await?;
    Ok(())
}
