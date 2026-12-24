//! What an account has paid for.
use sqlx::PgConnection;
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
