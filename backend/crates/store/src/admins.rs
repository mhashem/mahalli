//! Platform admins and their sessions. An admin is not a user of any account.
use serde_json::json;
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{Error, Result, audit};

/// The signed-in admin a change is made by. Made only from a session.
#[derive(Debug, Clone, sqlx::FromRow)]
pub struct Admin {
    pub id: Uuid,
    pub name: String,
}

#[derive(sqlx::FromRow)]
pub struct AdminCredentials {
    #[sqlx(flatten)]
    pub admin: Admin,
    pub password_hash: String,
}

pub async fn create(db: &PgPool, name: &str, phone: &str, password_hash: &str) -> Result<()> {
    let mut tx = db.begin().await?;
    let id = sqlx::query_scalar(
        "insert into platform_admins (name, phone, password_hash) values ($1, $2, $3) returning id",
    )
    .bind(name)
    .bind(phone)
    .bind(password_hash)
    .fetch_one(&mut *tx)
    .await?;
    audit::record_ours(&mut tx, None, None, "admin_added", id, json!({})).await?;
    tx.commit().await?;
    Ok(())
}

pub async fn by_phone(db: &PgPool, phone: &str) -> Result<Option<AdminCredentials>> {
    let found =
        sqlx::query_as("select id, name, password_hash from platform_admins where phone = $1 and active")
            .bind(phone)
            .fetch_optional(db)
            .await?;
    Ok(found)
}

/// Starts a session, if the password that was checked still holds. See `sessions::start`.
pub async fn start_session(
    db: &PgPool,
    token_hash: &[u8; 32],
    checked: &AdminCredentials,
    now: OffsetDateTime,
    expires_at: OffsetDateTime,
) -> Result<()> {
    sqlx::query("delete from admin_sessions where admin_id = $1 and expires_at <= $2")
        .bind(checked.admin.id)
        .bind(now)
        .execute(db)
        .await?;
    let started = sqlx::query(
        "insert into admin_sessions (token_hash, admin_id, expires_at)
         select $1, id, $3 from platform_admins where id = $2 and active and password_hash = $4 for share",
    )
    .bind(token_hash)
    .bind(checked.admin.id)
    .bind(expires_at)
    .bind(&checked.password_hash)
    .execute(db)
    .await?;
    if started.rows_affected() == 1 {
        Ok(())
    } else {
        Err(Error::PasswordChanged)
    }
}

pub async fn find_session(db: &PgPool, token_hash: &[u8; 32], now: OffsetDateTime) -> Result<Option<Admin>> {
    let admin = sqlx::query_as(
        "select a.id, a.name from admin_sessions s join platform_admins a on a.id = s.admin_id
         where s.token_hash = $1 and s.expires_at > $2 and a.active",
    )
    .bind(token_hash)
    .bind(now)
    .fetch_optional(db)
    .await?;
    Ok(admin)
}

pub async fn end_session(db: &PgPool, token_hash: &[u8; 32]) -> Result<()> {
    sqlx::query("delete from admin_sessions where token_hash = $1")
        .bind(token_hash)
        .execute(db)
        .await?;
    Ok(())
}
