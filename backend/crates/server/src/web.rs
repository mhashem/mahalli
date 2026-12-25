//! The built web app: its files, and its page for every path that a door can have.
use std::path::Path;

use axum::Router;
use axum::extract::{Request, State};
use axum::http::uri::{PathAndQuery, Uri};
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use mahalli_api::ApiError;
use tower::ServiceExt;
use tower_http::services::ServeDir;

/// Vite puts a hash of the content in these names, so what a name holds never changes.
const NEVER_CHANGE: &str = "/assets/";

pub fn routes(dir: Option<&Path>) -> Router {
    match dir {
        Some(dir) => {
            let files = ServeDir::new(dir).append_index_html_on_directories(false);
            Router::new().fallback(give).with_state(files)
        }
        None => Router::new().fallback(async || nothing()),
    }
}

async fn give(State(files): State<ServeDir>, mut request: Request) -> Response {
    let path = request.uri().path();
    if path == "/api" || path.starts_with("/api/") {
        return nothing();
    }
    let kept = if path.starts_with(NEVER_CHANGE) {
        "public, max-age=31536000, immutable"
    } else {
        // Ask every time whether it is still the same: a kept page would look for scripts of the last release.
        "no-cache"
    };
    if is_page(path) {
        *request.uri_mut() = Uri::from(PathAndQuery::from_static("/index.html"));
    }
    match files.oneshot(request).await {
        Ok(reply) if reply.status() == StatusCode::NOT_FOUND => nothing(),
        Ok(reply) => {
            let mut reply = reply.into_response();
            reply
                .headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static(kept));
            reply
        }
        Err(never) => match never {},
    }
}

/// Screens have no dot in their path and files do. The app itself finds the door.
fn is_page(path: &str) -> bool {
    let last = path.rsplit('/').next().unwrap_or_default();
    !path.starts_with(NEVER_CHANGE) && !last.contains('.')
}

fn nothing() -> Response {
    ([(header::CACHE_CONTROL, "no-store")], ApiError::NotFound).into_response()
}
