//! Tills. Each is enrolled to one branch and known by the SHA-256 of its token.
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{Actor, Error, Result, audit, branches, events};

#[derive(Debug, sqlx::FromRow)]
pub struct Device {
    pub id: Uuid,
    pub name: String,
    pub number: i32,
    pub last_seen_at: Option<OffsetDateTime>,
    pub pending: i32,
    pub version: Option<String>,
    pub revoked: bool,
}

/// A till that showed a good token.
#[derive(Debug, Clone, Copy, sqlx::FromRow)]
pub struct Till {
    pub device_id: Uuid,
    pub branch_id: Uuid,
}

pub async fn list(db: &PgPool, actor: &Actor, branch_id: Uuid) -> Result<Vec<Device>> {
    branches::check_access(db, actor, branch_id).await?;
    let devices = sqlx::query_as(
        "select id, name, number, last_seen_at, pending, version, revoked_at is not null as revoked
         from devices where branch_id = $1 order by number",
    )
    .bind(branch_id)
    .fetch_all(db)
    .await?;
    Ok(devices)
}

pub async fn enrol(
    db: &PgPool,
    actor: &Actor,
    branch_id: Uuid,
    name: &str,
    token_hash: &[u8; 32],
) -> Result<Device> {
    branches::check_access(db, actor, branch_id).await?;
    let mut tx = db.begin().await?;
    // Holds the branch, so two tills enrolled at once do not get the same number.
    events::lock_soon(&mut tx, branch_id).await?;
    let device: Device = sqlx::query_as(
        "insert into devices (branch_id, name, number, token_hash)
         select $1, $2, coalesce(max(number), 0) + 1, $3 from devices where branch_id = $1
         returning id, name, number, last_seen_at, pending, version, false as revoked",
    )
    .bind(branch_id)
    .bind(name)
    .bind(token_hash)
    .fetch_one(&mut *tx)
    .await?;
    audit::record(
        &mut tx,
        actor,
        "device_enrolled",
        device.id,
        json!({ "branch": branch_id }),
    )
    .await?;
    tx.commit().await?;
    Ok(device)
}

/// The till itself. `id` comes from its token, so it can only be its own.
pub async fn own(db: &PgPool, id: Uuid) -> Result<Device> {
    let device = sqlx::query_as(
        "select id, name, number, last_seen_at, pending, version, revoked_at is not null as revoked
         from devices where id = $1",
    )
    .bind(id)
    .fetch_optional(db)
    .await?;
    device.ok_or(Error::NotFound)
}

/// Stops the token for good. Doing it again changes nothing.
pub async fn revoke(db: &PgPool, actor: &Actor, id: Uuid) -> Result<()> {
    let branch_id: Option<Uuid> = sqlx::query_scalar("select branch_id from devices where id = $1")
        .bind(id)
        .fetch_optional(db)
        .await?;
    branches::check_access(db, actor, branch_id.ok_or(Error::NotFound)?).await?;
    let mut tx = db.begin().await?;
    let stopped = sqlx::query("update devices set revoked_at = now() where id = $1 and revoked_at is null")
        .bind(id)
        .execute(&mut *tx)
        .await?;
    if stopped.rows_affected() > 0 {
        audit::record(
            &mut tx,
            actor,
            "device_revoked",
            id,
            json!({ "branch": branch_id }),
        )
        .await?;
    }
    tx.commit().await?;
    Ok(())
}

/// The till behind a token. A stopped account is no reason to refuse: its sales must not be lost.
pub async fn find(db: &PgPool, token_hash: &[u8; 32]) -> Result<Option<Till>> {
    let till = sqlx::query_as(
        "select id as device_id, branch_id from devices where token_hash = $1 and revoked_at is null",
    )
    .bind(token_hash)
    .fetch_optional(db)
    .await?;
    Ok(till)
}

/// Keeps what a till says about itself when it syncs.
pub(crate) async fn seen(
    conn: &mut PgConnection,
    id: Uuid,
    now: OffsetDateTime,
    pending: i32,
    version: &str,
) -> Result<()> {
    sqlx::query("update devices set last_seen_at = $2, pending = $3, version = $4 where id = $1")
        .bind(id)
        .bind(now)
        .bind(pending)
        .bind(version)
        .execute(conn)
        .await?;
    Ok(())
}
