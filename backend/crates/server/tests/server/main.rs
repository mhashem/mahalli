//! Tests of the real program: each starts it as a process of its own, on a database of its own.
// Clippy allows these inside `#[test]` functions only, and helpers are outside them.
#![allow(clippy::unwrap_used)]

mod address;
mod backup;
mod database;
mod headers;
mod logs;
mod metrics;
mod network;
mod starting;
mod stopping;
mod support;
mod web;
mod whatsapp;
