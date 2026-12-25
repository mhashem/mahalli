//! mahalli: the program. It reads its settings, wires the parts together and stops cleanly.
mod admin;
mod app;
mod caller;
mod config;
mod database;
mod demo;
mod headers;
mod health;
mod jobs;
mod metrics;
mod rebuild;
mod requests;
mod run;
mod web;
mod whatsapp;

use std::env;
use std::process::ExitCode;

use config::Config;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> ExitCode {
    let done = match env::args().nth(1).as_deref() {
        None => serve().await,
        Some("health") => ask_health().await,
        Some("admin") => admin::run().await.map_err(|error| format!("{error:#}")),
        Some("rebuild") => rebuild::run().await.map_err(|error| format!("{error:#}")),
        Some("demo") => demo::run().await.map_err(|error| format!("{error:#}")),
        Some(_) => Err("usage: mahalli [health | admin create | rebuild | demo]".into()),
    };
    match done {
        Ok(()) => ExitCode::SUCCESS,
        Err(why) => {
            eprintln!("{why}");
            ExitCode::FAILURE
        }
    }
}

async fn serve() -> Result<(), String> {
    let config =
        Config::read(setting).map_err(|wrong| format!("Wrong settings:\n  {}", wrong.join("\n  ")))?;
    let level = EnvFilter::try_from_env("RUST_LOG").unwrap_or_else(|_| EnvFilter::new("info"));
    tracing_subscriber::fmt()
        .json()
        .with_span_list(false)
        .with_env_filter(level)
        .init();
    run::run(config).await.map_err(|error| {
        tracing::error!(error = format!("{error:#}"), "cannot go on");
        format!("mahalli stopped: {error:#}")
    })
}

/// For the health check of the container, whose image has nothing else that could ask.
async fn ask_health() -> Result<(), String> {
    let address = config::internal_address(setting)?;
    health::ask(address).await.map_err(|error| error.to_string())
}

/// Compose passes a setting that nobody filled in as an empty one.
fn setting(name: &str) -> Option<String> {
    env::var(name).ok().filter(|value| !value.is_empty())
}
