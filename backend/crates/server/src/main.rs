use std::env;
use std::net::SocketAddr;

use anyhow::{Context, bail};
use mahalli_api::{AppState, Clock};
use mahalli_store::{PgPool, read_tables};
use tokio::net::TcpListener;
use uuid::Uuid;

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().json().init();
    let database_url = env::var("DATABASE_URL").context("DATABASE_URL is not set")?;
    let db = mahalli_store::connect(&database_url)
        .await
        .context("cannot prepare the database")?;
    let args: Vec<String> = env::args().skip(1).collect();
    match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [] => serve(db).await,
        ["rebuild"] => rebuild(&db, read_tables::branches(&db).await?).await,
        ["rebuild", branch] => rebuild(&db, vec![branch.parse().context("not a branch id")?]).await,
        _ => bail!("usage: mahalli [rebuild [branch-id]]"),
    }
}

/// Makes the tables that reports read again from the events. It can run while the server does.
async fn rebuild(db: &PgPool, branches: Vec<Uuid>) -> anyhow::Result<()> {
    for branch in branches {
        read_tables::rebuild(db, branch)
            .await
            .with_context(|| format!("cannot rebuild branch {branch}"))?;
        tracing::info!(%branch, "rebuilt");
    }
    Ok(())
}

async fn serve(db: PgPool) -> anyhow::Result<()> {
    let listen = env::var("LISTEN").unwrap_or_else(|_| "0.0.0.0:8080".into());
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
