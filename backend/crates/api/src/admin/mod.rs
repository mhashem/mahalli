//! What platform admins do. Every handler takes a [`Platform`](crate::auth::Platform), and no answer holds
//! what a shop sells: `tests/api/admin_privacy.rs` walks them all.
mod accounts;
mod audit;
mod billing;
mod offer;
mod overview;
mod plans;
mod session;

pub use session::create_admin;

use crate::router::Routes;

pub fn routes() -> Routes {
    Routes::default()
        .merge(session::routes())
        .merge(overview::routes())
        .merge(accounts::routes())
        .merge(plans::routes())
        .merge(billing::routes())
        .merge(offer::routes())
        .merge(audit::routes())
}
