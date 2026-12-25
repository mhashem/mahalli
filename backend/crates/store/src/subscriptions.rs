//! What an account has paid for.
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::admins::Admin;
use crate::{Error, Result, audit};

#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Subscription {
    pub trial_ends: OffsetDateTime,
    pub paid_until: Option<OffsetDateTime>,
}

/// What the amount is worked out from. The plan is there as a whole or not at all, and so is the discount.
#[derive(Debug, sqlx::FromRow)]
pub struct Terms {
    #[sqlx(flatten)]
    pub subscription: Subscription,
    pub plan_id: Option<Uuid>,
    pub plan_name: Option<String>,
    pub base_cents: Option<i64>,
    pub per_branch_cents: Option<i64>,
    pub per_user_cents: Option<i64>,
    pub discount_pct: Option<i32>,
    pub discount_until: Option<OffsetDateTime>,
}

#[derive(Default)]
pub struct Change {
    pub plan_id: Option<Uuid>,
    pub discount_pct: Option<i32>,
    pub discount_until: Option<OffsetDateTime>,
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

/// Changes what is given and keeps the rest.
pub async fn update(db: &PgPool, admin: &Admin, account_id: Uuid, change: &Change) -> Result<()> {
    let mut tx = db.begin().await?;
    if let Some(plan) = change.plan_id {
        check_plan(&mut tx, account_id, plan).await?;
    }
    let changed = sqlx::query(
        "update subscriptions set plan_id = coalesce($2, plan_id), discount_pct = coalesce($3, discount_pct),
           discount_until = coalesce($4, discount_until)
         where account_id = $1",
    )
    .bind(account_id)
    .bind(change.plan_id)
    .bind(change.discount_pct)
    .bind(change.discount_until)
    .execute(&mut *tx)
    .await?;
    if changed.rows_affected() == 0 {
        return Err(Error::NotFound);
    }
    let details = json!({
        "planId": change.plan_id, "discountPct": change.discount_pct,
        "discountUntil": change.discount_until.map(|t| t.unix_timestamp_nanos() / 1_000_000),
    });
    audit::record_ours(
        &mut tx,
        Some(admin),
        Some(account_id),
        "subscription_changed",
        account_id,
        details,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// A retired plan is only for the accounts that have it already.
async fn check_plan(conn: &mut PgConnection, account_id: Uuid, plan_id: Uuid) -> Result<()> {
    let allowed: Option<bool> = sqlx::query_scalar(
        "select active or exists (select from subscriptions where account_id = $2 and plan_id = $1)
         from plans where id = $1 for share",
    )
    .bind(plan_id)
    .bind(account_id)
    .fetch_optional(conn)
    .await?;
    match allowed {
        Some(true) => Ok(()),
        Some(false) => Err(Error::PlanRetired),
        None => Err(Error::NotFound),
    }
}
