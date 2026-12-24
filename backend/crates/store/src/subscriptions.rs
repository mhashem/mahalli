//! What an account has paid for.
use sqlx::PgConnection;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::Result;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Status {
    Trial,
    Active,
    Late,
}

#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Subscription {
    pub trial_ends: OffsetDateTime,
    pub paid_until: Option<OffsetDateTime>,
}

impl Subscription {
    /// Where it stands at `now`, and until when; for a late one, since when.
    pub fn status(&self, now: OffsetDateTime) -> (Status, OffsetDateTime) {
        let paid_until = self.paid_until.unwrap_or(self.trial_ends);
        if now < self.trial_ends {
            (Status::Trial, self.trial_ends)
        } else if now < paid_until {
            (Status::Active, paid_until)
        } else {
            (Status::Late, paid_until.max(self.trial_ends))
        }
    }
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
