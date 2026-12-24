//! mahalli-store: every SQL statement of the server, one module per area. See docs/architecture.md
//!
//! How a module looks: plain functions that take the pool, and an [`Actor`] when they touch an account's
//! data. A function that changes something runs one transaction, audit row included. Functions that are
//! steps of a larger transaction take the open connection instead and stay inside the crate.
pub mod accounts;
mod actor;
pub mod admins;
pub mod attempts;
pub mod audit;
pub mod branches;
pub mod credentials;
pub mod devices;
mod error;
pub mod events;
pub mod payments;
pub mod plans;
pub mod platform;
pub mod sessions;
pub mod subscriptions;
pub mod users;

pub use actor::Actor;
pub use error::{Error, Result};
pub use sqlx::PgPool;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!();

/// Connects and brings the database up to date.
pub async fn connect(url: &str) -> std::result::Result<PgPool, sqlx::Error> {
    let db = PgPool::connect(url).await?;
    MIGRATOR.run(&db).await?;
    Ok(db)
}
