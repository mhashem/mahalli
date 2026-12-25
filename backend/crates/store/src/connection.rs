//! Reaching PostgreSQL, and noticing when it is away.
use std::time::Duration;

use sqlx::migrate::{MigrateError, Migrator};
use sqlx::pool::PoolOptions;
use sqlx::postgres::PgConnectOptions;
use sqlx::{Connection, PgConnection, PgPool};
use tokio::time::timeout;

use crate::MIGRATOR;

/// A database that takes longer than this to say hello is away.
const PATIENCE: Duration = Duration::from_secs(2);

/// PostgreSQL compiles a query that looks expensive. Ours are short, and compiling took longer than running them.
const NO_COMPILING: [(&str, &str); 1] = [("jit", "off")];

/// A pool that connects when it is first used, so the server can start before its database.
pub fn pool(database: PgConnectOptions, connections: u32) -> PgPool {
    PoolOptions::new()
        .max_connections(connections)
        .acquire_timeout(PATIENCE)
        // Without this a line that died in the middle of a query would keep its place in the pool until
        // TCP gives up on it, which takes a quarter of an hour.
        .after_release(|line, _| Box::pin(async { says_hello(line).await.map(|()| true) }))
        .connect_lazy_with(database.options(NO_COMPILING))
}

/// Whether PostgreSQL answers right now.
pub async fn answers(db: &PgPool) -> bool {
    match db.acquire().await {
        Ok(mut line) => says_hello(&mut line).await.is_ok(),
        Err(_) => false,
    }
}

async fn says_hello(line: &mut PgConnection) -> Result<(), sqlx::Error> {
    timeout(PATIENCE, line.ping())
        .await
        .map_err(|_| sqlx::Error::PoolTimedOut)?
}

/// Brings the database up to date. One that a newer release already changed is fine: after a roll back
/// this release works on it, because a migration must leave the release before it working.
pub async fn migrate(db: &PgPool) -> Result<(), MigrateError> {
    let mut ours = Migrator {
        migrations: MIGRATOR.migrations.clone(),
        ..Migrator::DEFAULT
    };
    ours.set_ignore_missing(true).run(db).await
}
