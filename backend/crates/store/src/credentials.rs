//! What signing in with phone and password needs. Users without a password are not found here.
use serde_json::json;
use sqlx::PgPool;

use crate::{Actor, Error, Result, audit, sessions};

#[derive(sqlx::FromRow)]
pub struct Credentials {
    #[sqlx(flatten)]
    pub actor: Actor,
    pub phone: String,
    pub password_hash: String,
    pub account_active: bool,
}

pub async fn by_phone(db: &PgPool, phone: &str) -> Result<Option<Credentials>> {
    let found = sqlx::query_as(
        "select u.account_id, u.id as user_id, u.role, u.phone, u.password_hash, a.active as account_active
         from users u join accounts a on a.id = u.account_id
         where u.phone = $1 and u.active and u.password_hash is not null",
    )
    .bind(phone)
    .fetch_optional(db)
    .await?;
    Ok(found)
}

pub async fn of_actor(db: &PgPool, actor: &Actor) -> Result<Credentials> {
    let own = sqlx::query_as(
        "select u.account_id, u.id as user_id, u.role, u.phone, u.password_hash, a.active as account_active
         from users u join accounts a on a.id = u.account_id where u.id = $1 and u.account_id = $2",
    )
    .bind(actor.user_id)
    .bind(actor.account_id)
    .fetch_one(db)
    .await?;
    Ok(own)
}

/// Sets the caller's own password, if it is still the one checked, and ends every session but the one that asked.
pub async fn replace(
    db: &PgPool,
    actor: &Actor,
    checked: &str,
    password_hash: &str,
    session: &[u8; 32],
) -> Result<()> {
    let mut tx = db.begin().await?;
    let changed = sqlx::query(
        "update users set password_hash = $3
         where id = $1 and account_id = $2 and active and password_hash = $4",
    )
    .bind(actor.user_id)
    .bind(actor.account_id)
    .bind(password_hash)
    .bind(checked)
    .execute(&mut *tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(Error::PasswordChanged);
    }
    sessions::end_others(&mut tx, actor.user_id, session).await?;
    audit::record(&mut tx, actor, "password_changed", actor.user_id, json!({})).await?;
    tx.commit().await?;
    Ok(())
}
