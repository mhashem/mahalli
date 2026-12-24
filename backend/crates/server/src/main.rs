mod admin;

use std::env;
use std::net::SocketAddr;

use anyhow::Context;
use mahalli_api::{AppState, Clock};
use tokio::net::TcpListener;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().json().init();
    let database_url = env::var("DATABASE_URL").context("DATABASE_URL is not set")?;
    if admin::run(&database_url).await? {
        return Ok(());
    }
    let listen = env::var("LISTEN").unwrap_or_else(|_| "0.0.0.0:8080".into());

    let db = mahalli_store::connect(&database_url)
        .await
        .context("cannot prepare the database")?;
    let behind_proxy = env::var("BEHIND_PROXY").is_ok_and(|v| v == "true");
    let app = mahalli_api::app(AppState {
        db,
        clock: Clock::system(),
        behind_proxy,
    });

    let listener = TcpListener::bind(&listen)
        .await
        .with_context(|| format!("cannot listen on {listen}"))?;
    tracing::info!(%listen, "ready");
    // The address of the caller is what the login limit counts by.
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await?;
    Ok(())
}
