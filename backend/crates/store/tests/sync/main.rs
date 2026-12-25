//! Taking events from tills, and the read tables they add up to.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

mod histories;
mod rebuild;
#[path = "../support/mod.rs"]
mod support;
mod tables;
mod undo;
mod world;
