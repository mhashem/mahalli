//! `/healthz`: the process runs. `/readyz`: it can also reach its database.
use std::io::{Error, Result};
use std::net::SocketAddr;
use std::time::Duration;

use axum::Router;
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::get;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;
use tokio::time::timeout;

use crate::database::Database;

pub fn routes(database: Database) -> Router {
    Router::new()
        .route("/healthz", get(async || "ok\n"))
        .route("/readyz", get(ready))
        .with_state(database)
}

async fn ready(State(database): State<Database>) -> (StatusCode, &'static str) {
    if database.is_up() {
        (StatusCode::OK, "ready\n")
    } else {
        (StatusCode::SERVICE_UNAVAILABLE, "no database\n")
    }
}

/// Asks a running server whether it is ready.
pub async fn ask(internal: SocketAddr) -> Result<()> {
    let reply = timeout(Duration::from_secs(3), get_readyz(internal)).await??;
    if reply.starts_with("HTTP/1.1 200") || reply.starts_with("HTTP/1.0 200") {
        Ok(())
    } else {
        Err(Error::other("not ready"))
    }
}

async fn get_readyz(internal: SocketAddr) -> Result<String> {
    let mut stream = TcpStream::connect(internal).await?;
    stream.write_all(b"GET /readyz HTTP/1.0\r\n\r\n").await?;
    let mut reply = String::new();
    stream.read_to_string(&mut reply).await?;
    Ok(reply)
}
