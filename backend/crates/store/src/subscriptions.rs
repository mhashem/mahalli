//! What an account has paid for.
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::Result;

#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Subscription {
    pub trial_ends: OffsetDateTime,
    pub paid_until: Option<OffsetDateTime>,
}

pub(crate) async fn start_trial(
    conn: &mut PgConnection,
    account_id: Uuid,
    now: OffsetDateTime,
) -> Result<()> {
    sqlx::query(
        "insert into subscriptions (account_id, trial_ends)
         select $1, $2 + make_interval(days => trial_days) from platform_settings",
    )
    .bind(account_id)
    .bind(now)
    .execute(conn)
    .await?;
    Ok(())
}

/// The name of a branch, and what its account has paid for: what a till shows of the shop.
pub async fn at_till(db: &PgPool, branch_id: Uuid) -> Result<(String, Subscription)> {
    let (name, trial_ends, paid_until) = sqlx::query_as(
        "select b.name, s.trial_ends, s.paid_until
         from branches b join subscriptions s on s.account_id = b.account_id where b.id = $1",
    )
    .bind(branch_id)
    .fetch_one(db)
    .await?;
    let subscription = Subscription {
        trial_ends,
        paid_until,
    };
    Ok((name, subscription))
}
