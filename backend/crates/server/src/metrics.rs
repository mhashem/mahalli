//! Numbers about the server for Prometheus. Any crate can add one with the `metrics` macros.
use std::time::Duration;

use axum::Router;
use axum::http::header;
use axum::routing::get;
use metrics::{counter, gauge, histogram};
use metrics_exporter_prometheus::{BuildError, Matcher, PrometheusBuilder, PrometheusHandle};

use crate::database::Database;

const SECONDS: &str = "http_request_seconds";
/// Around the goal of 50 ms.
const STEPS: [f64; 10] = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 5.0, 20.0];

pub fn install() -> Result<PrometheusHandle, BuildError> {
    PrometheusBuilder::new()
        .set_buckets_for_metric(Matcher::Full(SECONDS.into()), &STEPS)?
        .install_recorder()
}

/// `method` and `route` must come from a fixed list: each new pair is kept for as long as we run.
pub fn answered(method: &'static str, route: &str, status: u16, took: Duration) {
    let route = route.to_owned();
    let status = status.to_string();
    counter!("http_requests_total", "method" => method, "route" => route.clone(), "status" => status)
        .increment(1);
    histogram!(SECONDS, "method" => method, "route" => route).record(took);
}

pub fn routes(handle: PrometheusHandle, database: Database) -> Router {
    let show = async move || {
        gauge!("database_up").set(u8::from(database.is_up()));
        gauge!("database_connections").set(database.calls.size());
        let text = [(header::CONTENT_TYPE, "text/plain; version=0.0.4")];
        (text, handle.render())
    };
    Router::new().route("/metrics", get(show))
}
