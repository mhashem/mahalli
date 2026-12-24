//! One line in the logs for each request, with an id that the answer carries too. Nothing personal goes in:
//! no address, and the route in place of the path, because a path or query can hold a name or a phone.
use std::time::Instant;

use axum::extract::{MatchedPath, Request};
use axum::http::{HeaderValue, Method};
use axum::middleware::Next;
use axum::response::Response;
use tracing::Instrument;
use uuid::Uuid;

use crate::metrics;

pub async fn follow(request: Request, next: Next) -> Response {
    let id = Uuid::new_v4().to_string();
    let method = name_of(request.method());
    let route = route_of(&request);
    let span = tracing::info_span!("request", id, method, route);
    let answer = async {
        let start = Instant::now();
        let mut reply = next.run(request).await;
        let (status, took) = (reply.status().as_u16(), start.elapsed());
        metrics::answered(method, &route, status, took);
        let ms = u64::try_from(took.as_millis()).unwrap_or(u64::MAX);
        tracing::info!(status, ms, "answered");
        if let Ok(id) = HeaderValue::from_str(&id) {
            reply.headers_mut().insert("x-request-id", id);
        }
        reply
    };
    answer.instrument(span.clone()).await
}

fn route_of(request: &Request) -> String {
    match request.extensions().get::<MatchedPath>() {
        Some(path) if !path.as_str().contains('*') => path.as_str().to_owned(),
        _ => "other".into(),
    }
}

/// A caller can make up a method.
fn name_of(method: &Method) -> &'static str {
    match *method {
        Method::GET => "GET",
        Method::HEAD => "HEAD",
        Method::POST => "POST",
        Method::PATCH => "PATCH",
        Method::DELETE => "DELETE",
        Method::PUT => "PUT",
        Method::OPTIONS => "OPTIONS",
        _ => "other",
    }
}
