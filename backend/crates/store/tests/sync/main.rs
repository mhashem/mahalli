//! Taking events from tills, the read tables they add up to, and the reports made from those.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

mod days;
mod histories;
mod rebuild;
mod reports;
#[path = "../support/mod.rs"]
mod support;
mod tables;
mod undo;
mod world;
