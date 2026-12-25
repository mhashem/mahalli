//! Whether PostgreSQL is there, and what callers of the API hear while it is not.
use std::sync::Arc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::{StatusCode, header};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use mahalli_store::{MigrateError, PgConnectOptions, PgPool};
use serde_json::json;
use tokio::time::{sleep, timeout};

/// The longest a call may take, its body included. PostgreSQL ends a statement at the same moment,
/// because it would not notice that nobody waits any more.
pub const LONGEST_CALL: Duration = Duration::from_secs(20);
const CONNECTIONS: u32 = 10;
const WHATSAPP_CONNECTIONS: u32 = 4;
const CHECK_EVERY: Duration = Duration::from_secs(1);

#[derive(Clone)]
pub struct Database {
    pub calls: PgPool,
    /// One connection of its own, so a busy server does not look like one without a database. It also runs
    /// the migrations, which may take longer than a call.
    checks: PgPool,
    /// For what comes from and goes to WhatsApp, so that however much it is, no till waits for a connection.
    pub whatsapp: PgPool,
    up: Arc<AtomicBool>,
}

impl Database {
    /// Connects to nothing yet.
    pub fn new(options: PgConnectOptions) -> Self {
        let limit = [("statement_timeout", LONGEST_CALL.as_millis().to_string())];
        Self {
            calls: mahalli_store::pool(options.clone().options(limit.clone()), CONNECTIONS),
            whatsapp: mahalli_store::pool(options.clone().options(limit), WHATSAPP_CONNECTIONS),
            checks: mahalli_store::pool(options, 1),
            up: Arc::default(),
        }
    }

    /// Waits for PostgreSQL as long as it takes, then brings the tables up to date.
    pub async fn prepare(&self) -> Result<(), MigrateError> {
        while !mahalli_store::answers(&self.checks).await {
            tracing::warn!("waiting for the database");
            sleep(CHECK_EVERY).await;
        }
        mahalli_store::migrate(&self.checks).await?;
        self.up.store(true, Ordering::Relaxed);
        Ok(())
    }

    /// Up to date and there, as of the last look.
    pub fn is_up(&self) -> bool {
        self.up.load(Ordering::Relaxed)
    }

    /// Looks again. Only for after [`Self::prepare`].
    pub async fn look(&self) -> bool {
        let up = mahalli_store::answers(&self.checks).await;
        if self.up.swap(up, Ordering::Relaxed) != up {
            tracing::warn!(up, "the database went away or came back");
        }
        up
    }

    /// Looks every second until it is dropped.
    pub async fn watch(&self) {
        loop {
            sleep(CHECK_EVERY).await;
            self.look().await;
        }
    }

    pub async fn close(&self) {
        self.calls.close().await;
        self.whatsapp.close().await;
        self.checks.close().await;
    }
}

/// Answers 503 at once while the database is away, instead of keeping every caller waiting for it.
pub async fn guard(State(database): State<Database>, request: Request, next: Next) -> Response {
    if !database.is_up() {
        return unavailable();
    }
    match timeout(LONGEST_CALL, next.run(request)).await {
        Ok(reply) if reply.status() == StatusCode::INTERNAL_SERVER_ERROR => {
            // It may have gone since the last look; then nothing is wrong with the request.
            if database.is_up() && database.look().await {
                reply
            } else {
                unavailable()
            }
        }
        Ok(reply) => reply,
        Err(_) => unavailable(),
    }
}

/// In the shape that every refusal of the API has.
fn unavailable() -> Response {
    let error = json!({ "code": "unavailable", "message": "السيرفر مش جاهز هلّق، جرّب بعد شوي" });
    (
        StatusCode::SERVICE_UNAVAILABLE,
        [(header::RETRY_AFTER, "5")],
        Json(json!({ "error": error })),
    )
        .into_response()
}

#[cfg(test)]
mod tests {
    use axum::Router;
    use axum::body::Body;
    use axum::middleware::from_fn_with_state;
    use axum::routing::get;
    use tokio::time::Instant;
    use tower::ServiceExt;

    use super::*;

    #[tokio::test(start_paused = true)]
    async fn a_call_that_takes_too_long_is_given_up() {
        let database = Database::new(PgConnectOptions::new());
        database.up.store(true, Ordering::Relaxed);
        let app = Router::new()
            .route("/", get(std::future::pending::<()>))
            .layer(from_fn_with_state(database, guard));
        let start = Instant::now();
        let reply = app.oneshot(Request::new(Body::empty())).await.unwrap();
        assert_eq!(reply.status(), StatusCode::SERVICE_UNAVAILABLE);
        assert_eq!(start.elapsed().as_secs(), LONGEST_CALL.as_secs());
    }
}
