//! Who changed what. Rows are written in the transaction that makes the change.
use serde_json::Value;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::admins::Admin;
use crate::{Actor, Result};

/// Writes down a change by a user. `details` must never hold a secret.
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

/// Writes down a change of ours. No admin: made by a command on the server itself.
pub(crate) async fn record_ours(
    conn: &mut PgConnection,
    admin: Option<&Admin>,
    account_id: Option<Uuid>,
    action: &str,
    target: Uuid,
    details: Value,
) -> Result<()> {
    sqlx::query(
        "insert into audit (account_id, by_admin, action, target, details) values ($1, $2, $3, $4, $5)",
    )
    .bind(account_id)
    .bind(admin.map(|a| a.id))
    .bind(action)
    .bind(target)
    .bind(details)
    .execute(conn)
    .await?;
    Ok(())
}

#[derive(Debug, sqlx::FromRow)]
pub struct Row {
    pub id: i64,
    pub at: OffsetDateTime,
    pub action: String,
    pub target: Uuid,
    pub account_id: Option<Uuid>,
    pub account_name: Option<String>,
    pub by_name: Option<String>,
    pub by_admin: bool,
    /// Only for changes of ours. What users change is the shop's own business, so of that an admin learns
    /// who and which, not what it says.
    pub details: Option<Value>,
}

/// For platform admins, newest first, from before the row `before`.
pub async fn list(
    db: &PgPool,
    account_id: Option<Uuid>,
    before: Option<i64>,
    limit: i64,
) -> Result<Vec<Row>> {
    let rows = sqlx::query_as(
        "select x.id, x.at, x.action, x.target, x.account_id, a.name as account_name,
           coalesce(p.name, u.name) as by_name, p.id is not null as by_admin,
           case when x.by_user is null then x.details end as details
         from audit x left join accounts a on a.id = x.account_id
           left join platform_admins p on p.id = x.by_admin left join users u on u.id = x.by_user
         where ($1::uuid is null or x.account_id = $1) and ($2::bigint is null or x.id < $2)
         order by x.id desc limit $3",
    )
    .bind(account_id)
    .bind(before)
    .bind(limit)
    .fetch_all(db)
    .await?;
    Ok(rows)
}
