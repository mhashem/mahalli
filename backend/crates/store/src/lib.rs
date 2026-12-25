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
mod connection;
pub mod credentials;
pub mod devices;
mod error;
pub mod events;
pub mod payments;
pub mod plans;
pub mod platform;
pub mod read_tables;
pub mod reports;
pub mod sessions;
pub mod subscriptions;
pub mod sync;
pub mod users;
pub mod whatsapp;

pub use actor::Actor;
pub use connection::{answers, migrate, pool};
pub use error::{Error, Result};
pub use sqlx::PgPool;
pub use sqlx::migrate::MigrateError;
pub use sqlx::postgres::PgConnectOptions;

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!();
