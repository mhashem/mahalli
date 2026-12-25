//! What an account can be asked to pay.
use mahalli_domain::subscription::Plan as Prices;
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use crate::admins::Admin;
use crate::{Error, Result, audit};

pub struct NewPlan {
    pub name: String,
    pub prices: Prices,
}

#[derive(Default)]
pub struct Change {
    pub name: Option<String>,
    pub base_cents: Option<i64>,
    pub per_branch_cents: Option<i64>,
    pub per_user_cents: Option<i64>,
    pub active: Option<bool>,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Plan {
    pub id: Uuid,
    pub name: String,
    pub base_cents: i64,
    pub per_branch_cents: i64,
    pub per_user_cents: i64,
    pub active: bool,
}

pub async fn list(db: &PgPool) -> Result<Vec<Plan>> {
    let plans = sqlx::query_as(
        "select id, name, base_cents, per_branch_cents, per_user_cents, active from plans
         order by created_at, id",
    )
    .fetch_all(db)
    .await?;
    Ok(plans)
}

pub async fn create(db: &PgPool, admin: &Admin, new: &NewPlan) -> Result<Plan> {
    let mut tx = db.begin().await?;
    let plan: Plan = sqlx::query_as(
        "insert into plans (name, base_cents, per_branch_cents, per_user_cents) values ($1, $2, $3, $4)
         returning id, name, base_cents, per_branch_cents, per_user_cents, active",
    )
    .bind(&new.name)
    .bind(new.prices.base_cents)
    .bind(new.prices.per_branch_cents)
    .bind(new.prices.per_user_cents)
    .fetch_one(&mut *tx)
    .await?;
    let details = json!({
        "name": plan.name, "baseCents": plan.base_cents, "perBranchCents": plan.per_branch_cents,
        "perUserCents": plan.per_user_cents,
    });
    audit::record_ours(&mut tx, Some(admin), None, "plan_added", plan.id, details).await?;
    tx.commit().await?;
    Ok(plan)
}

/// New prices hold at once for every account that has the plan.
pub async fn update(db: &PgPool, admin: &Admin, id: Uuid, change: &Change) -> Result<Plan> {
    let mut tx = db.begin().await?;
    let plan: Option<Plan> = sqlx::query_as(
        "update plans set name = coalesce($2, name), base_cents = coalesce($3, base_cents),
           per_branch_cents = coalesce($4, per_branch_cents), per_user_cents = coalesce($5, per_user_cents),
           active = coalesce($6, active)
         where id = $1 returning id, name, base_cents, per_branch_cents, per_user_cents, active",
    )
    .bind(id)
    .bind(&change.name)
    .bind(change.base_cents)
    .bind(change.per_branch_cents)
    .bind(change.per_user_cents)
    .bind(change.active)
    .fetch_optional(&mut *tx)
    .await?;
    let plan = plan.ok_or(Error::NotFound)?;
    let details = json!({
        "name": change.name, "baseCents": change.base_cents, "perBranchCents": change.per_branch_cents,
        "perUserCents": change.per_user_cents, "active": change.active,
    });
    audit::record_ours(&mut tx, Some(admin), None, "plan_changed", id, details).await?;
    tx.commit().await?;
    Ok(plan)
}
