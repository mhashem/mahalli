use serde_json::Value;
use sqlx::PgConnection;
use uuid::Uuid;

use crate::{Actor, Result};

/// Writes down a change, in the transaction that makes it. `details` must never hold a secret.
pub(crate) async fn record(
    conn: &mut PgConnection,
    actor: &Actor,
    action: &str,
    target: Uuid,
    details: Value,
) -> Result<()> {
    sqlx::query(
        "insert into audit (account_id, by_user, action, target, details) values ($1, $2, $3, $4, $5)",
    )
    .bind(actor.account_id)
    .bind(actor.user_id)
    .bind(action)
    .bind(target)
    .bind(details)
    .execute(conn)
    .await?;
    Ok(())
}
