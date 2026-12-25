//! Opening an account, and what its people see of it.
use mahalli_domain::access::Role;
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::branches::{self, NewBranch};
use crate::subscriptions::{self, Subscription};
use crate::{Actor, Result, audit};

pub struct NewAccount {
    pub account: String,
    /// The owner's name, phone and password.
    pub name: String,
    pub phone: String,
    pub password_hash: String,
    pub branch: NewBranch,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Profile {
    pub user_name: String,
    pub account_name: String,
    #[sqlx(flatten)]
    pub subscription: Subscription,
}

/// Opens the account with its owner, its first branch and its trial, or nothing at all.
pub async fn open(db: &PgPool, new: &NewAccount, now: OffsetDateTime) -> Result<Actor> {
    let mut tx = db.begin().await?;
    let actor = insert_with_owner(&mut tx, new).await?;
    subscriptions::start_trial(&mut tx, actor.account_id, now).await?;
    audit::record(&mut tx, &actor, "account_opened", actor.account_id, json!({})).await?;
    branches::open(&mut tx, &actor, &new.branch, None, now).await?;
    tx.commit().await?;
    Ok(actor)
}

async fn insert_with_owner(conn: &mut PgConnection, new: &NewAccount) -> Result<Actor> {
    let account_id: Uuid = sqlx::query_scalar("insert into accounts (name) values ($1) returning id")
        .bind(&new.account)
        .fetch_one(&mut *conn)
        .await?;
    let owner = sqlx::query_as(
        "insert into users (account_id, name, role, phone, password_hash) values ($1, $2, $3, $4, $5)
         returning account_id, id as user_id, role",
    )
    .bind(account_id)
    .bind(&new.name)
    .bind(Role::Owner.as_str())
    .bind(&new.phone)
    .bind(&new.password_hash)
    .fetch_one(conn)
    .await?;
    Ok(owner)
}

pub async fn profile(db: &PgPool, actor: &Actor) -> Result<Profile> {
    let profile = sqlx::query_as(
        "select u.name as user_name, a.name as account_name, s.trial_ends, s.paid_until
         from users u join accounts a on a.id = u.account_id join subscriptions s on s.account_id = a.id
         where u.id = $1 and a.id = $2",
    )
    .bind(actor.user_id)
    .bind(actor.account_id)
    .fetch_one(db)
    .await?;
    Ok(profile)
}

/// Whether this database holds any account. One that was never prepared holds none.
pub async fn any(db: &PgPool) -> Result<bool> {
    let prepared: bool = sqlx::query_scalar("select to_regclass('accounts') is not null")
        .fetch_one(db)
        .await?;
    if !prepared {
        return Ok(false);
    }
    let any = sqlx::query_scalar("select exists (select from accounts)")
        .fetch_one(db)
        .await?;
    Ok(any)
}
