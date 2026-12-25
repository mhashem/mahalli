//! mahalli-api: the HTTP side of the server. See docs/api.md for every route.
//!
//! A handler says who may call it by its first argument ([`auth`]), checks the body ([`input`]), calls one
//! function of the store and maps the answer. Each area is a module with its own `routes()`.
mod accounts;
mod admin;
pub mod auth;
mod branches;
mod devices;
mod error;
mod extract;
mod input;
mod login;
mod page;
mod reports;
mod router;
mod secrets;
mod state;
mod sync;
mod users;
mod whatsapp;

use axum::Router;
use axum::extract::DefaultBodyLimit;

pub use admin::create_admin;
pub use error::ApiError;
pub use router::{Auth, Route, Routes};
pub use state::{AppState, Clock};
pub use whatsapp::WhatsApp;

const LARGEST_BODY: usize = 2 * 1024 * 1024;

/// Every route under `/api/v1`. The tests walk this list, so a route cannot be added without them.
pub fn routes() -> Routes {
    Routes::default()
        .merge(accounts::routes())
        .merge(branches::routes())
        .merge(users::routes())
        .merge(devices::routes())
        .merge(sync::routes())
        .merge(reports::routes())
        .merge(admin::routes())
        .merge(whatsapp::routes())
}

pub fn app(state: AppState) -> Router {
    let api = routes()
        .into_router()
        .fallback(async || ApiError::NotFound)
        .method_not_allowed_fallback(async || ApiError::NotFound)
        .layer(DefaultBodyLimit::max(LARGEST_BODY));
    Router::new().nest("/api/v1", api).with_state(state)
}
