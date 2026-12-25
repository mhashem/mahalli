//! Everything the public port answers: the API, the web app and the health checks.
use axum::Router;
use axum::middleware::{from_fn, from_fn_with_state};
use mahalli_api::{AppState, Clock, WhatsApp};
use tower_http::compression::CompressionLayer;
use tower_http::compression::predicate::{DefaultPredicate, NotForContentType, Predicate};

use crate::config::Config;
use crate::database::Database;
use crate::{caller, database, headers, health, requests, web};

/// The last layer added is the first to see a request.
pub fn app(config: &Config, database: Database, whatsapp: Option<WhatsApp>) -> Router {
    let state = AppState {
        db: database.calls.clone(),
        clock: Clock::system(),
        // `caller::settle` leaves the header only when it can be believed.
        behind_proxy: true,
        whatsapp,
    };
    let api = mahalli_api::app(state)
        .layer(from_fn_with_state(database.clone(), database::guard))
        .layer(from_fn(headers::never_keep));
    // Fonts are compressed already.
    let worth_it = DefaultPredicate::new().and(NotForContentType::const_new("font/"));
    api.merge(health::routes(database))
        .merge(web::routes(config.web_dir.as_deref()))
        .layer(CompressionLayer::new().compress_when(worth_it))
        .layer(from_fn_with_state(config.https, headers::secure))
        .layer(from_fn_with_state(config.trusted_proxies.clone(), caller::settle))
        .layer(from_fn(requests::follow))
}
