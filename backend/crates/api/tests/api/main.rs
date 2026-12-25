//! Drives the whole API through `mahalli_api::app`, without a port, each test on its own database.
// Clippy allows these inside `#[test]` functions only, and helpers are outside them.
#![allow(clippy::unwrap_used)]

mod accounts;
mod admin_accounts;
mod admin_billing;
mod admin_pages;
mod admin_privacy;
mod admin_sign_in;
mod attention;
mod branches;
mod devices;
mod login_limit;
mod reports;
mod reports_csv;
mod requests;
mod route_table;
mod secrets;
mod support;
mod sync;
mod sync_rules;
mod till;
mod users;
mod whatsapp;
