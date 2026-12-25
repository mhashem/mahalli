//! Counts failed sign-ins, and sign-ups, in the database, so the limit holds over several servers.
use std::time::Duration;

use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;

use crate::{Error, Result};

const WINDOW: Duration = Duration::from_secs(15 * 60);

/// At most `most` failures of `key` within the window.
pub struct Limit {
    pub key: String,
    pub most: i64,
}

/// An attempt counted as failed until [`forgive`] says otherwise.
pub struct Attempt(Vec<i64>);

/// Counts the attempt before the password is looked at, so guesses sent at the same moment cannot all slip
/// under the limit. Give the limits in the same order everywhere: each holds a lock until all are counted.
pub async fn begin(db: &PgPool, limits: &[Limit], now: OffsetDateTime) -> Result<Attempt> {
    let mut tx = db.begin().await?;
    forget_old(&mut tx, now).await?;
    let mut ids = Vec::with_capacity(limits.len());
    for limit in limits {
        ids.push(count(&mut tx, limit, now).await?);
    }
    tx.commit().await?;
    Ok(Attempt(ids))
}

async fn count(conn: &mut PgConnection, limit: &Limit, now: OffsetDateTime) -> Result<i64> {
    sqlx::query("select pg_advisory_xact_lock(hashtextextended($1, 0))")
        .bind(&limit.key)
        .execute(&mut *conn)
        .await?;
    let (failures, oldest): (i64, Option<OffsetDateTime>) =
        sqlx::query_as("select count(*), min(at) from login_attempts where key = $1 and at > $2")
            .bind(&limit.key)
            .bind(now - WINDOW)
            .fetch_one(&mut *conn)
            .await?;
    if failures >= limit.most {
        let free_at = oldest.unwrap_or(now) + WINDOW;
        return Err(Error::TooMany {
            wait: (free_at - now).try_into().unwrap_or(WINDOW),
        });
    }
    let id = sqlx::query_scalar("insert into login_attempts (key, at) values ($1, $2) returning id")
        .bind(&limit.key)
        .bind(now)
        .fetch_one(conn)
        .await?;
    Ok(id)
}

/// Takes back an attempt that turned out right, and the earlier failures of `key` with it.
pub async fn forgive(db: &PgPool, attempt: &Attempt, key: &str) -> Result<()> {
    sqlx::query("delete from login_attempts where id = any($1) or key = $2")
        .bind(&attempt.0)
        .bind(key)
        .execute(db)
        .await?;
    Ok(())
}

async fn forget_old(conn: &mut PgConnection, now: OffsetDateTime) -> Result<()> {
    sqlx::query(
        "delete from login_attempts where id in
           (select id from login_attempts where at <= $1 for update skip locked)",
    )
    .bind(now - WINDOW)
    .execute(conn)
    .await?;
    Ok(())
}
