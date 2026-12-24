//! Portal sessions, known only by the SHA-256 of their token.
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{Actor, Error, Result};

/// Starts a session for a user whose password was just checked against `checked`. Hashing takes long enough
/// for the owner to change the user meanwhile, so the row is looked at again and held: either this sees the
/// change and fails, or the change comes after and ends this session with the others.
pub async fn start(
    db: &PgPool,
    token_hash: &[u8; 32],
    user_id: Uuid,
    checked: &str,
    now: OffsetDateTime,
    expires_at: OffsetDateTime,
) -> Result<()> {
    sqlx::query("delete from sessions where user_id = $1 and expires_at <= $2")
        .bind(user_id)
        .bind(now)
        .execute(db)
        .await?;
    let started = sqlx::query(
        "insert into sessions (token_hash, user_id, expires_at)
         select $1, id, $3 from users where id = $2 and active and password_hash = $4 for share",
    )
    .bind(token_hash)
    .bind(user_id)
    .bind(expires_at)
    .bind(checked)
    .execute(db)
    .await?;
    if started.rows_affected() == 1 {
        Ok(())
    } else {
        Err(Error::PasswordChanged)
    }
}

/// Who holds this token, as they are now: a change of role, or a stop of user or account, holds at once.
pub async fn find(db: &PgPool, token_hash: &[u8; 32], now: OffsetDateTime) -> Result<Option<Actor>> {
    let actor = sqlx::query_as(
        "select u.account_id, u.id as user_id, u.role
         from sessions s join users u on u.id = s.user_id join accounts a on a.id = u.account_id
         where s.token_hash = $1 and s.expires_at > $2 and u.active and a.active",
    )
    .bind(token_hash)
    .bind(now)
    .fetch_optional(db)
    .await?;
    Ok(actor)
}

pub async fn end(db: &PgPool, token_hash: &[u8; 32]) -> Result<()> {
    sqlx::query("delete from sessions where token_hash = $1")
        .bind(token_hash)
        .execute(db)
        .await?;
    Ok(())
}

pub(crate) async fn end_all(conn: &mut PgConnection, user_id: Uuid) -> Result<()> {
    sqlx::query("delete from sessions where user_id = $1")
        .bind(user_id)
        .execute(conn)
        .await?;
    Ok(())
}

pub(crate) async fn end_others(conn: &mut PgConnection, user_id: Uuid, keep: &[u8; 32]) -> Result<()> {
    sqlx::query("delete from sessions where user_id = $1 and token_hash <> $2")
        .bind(user_id)
        .bind(keep)
        .execute(conn)
        .await?;
    Ok(())
}
