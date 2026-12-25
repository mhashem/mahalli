//! What owners and managers ask over WhatsApp, and the daily summary they can choose to get.
//!
//! The webhook only writes down what came. Everything else is done by rounds that the server runs as background jobs
//! (`rounds`), on a pool of a few connections of their own, so a slow Meta or many messages never take one from a till.
mod answer;
mod hour;
mod rounds;
mod webhook;

use std::sync::Arc;

use mahalli_store::PgPool;
use mahalli_whatsapp::{Assistant, Keys, Messenger};

use crate::router::{Auth, Routes};
use crate::state::Clock;

pub fn routes() -> Routes {
    Routes::default()
        .get("/webhook/whatsapp", Auth::Meta, webhook::shake_hands)
        .post("/webhook/whatsapp", Auth::Meta, webhook::receive)
        .get("/me/summary", Auth::User, hour::get)
        .patch("/me/summary", Auth::User, hour::set)
}

/// WhatsApp when it is on.
#[derive(Clone)]
pub struct WhatsApp(Arc<Parts>);

struct Parts {
    db: PgPool,
    clock: Clock,
    keys: Keys,
    messenger: Arc<dyn Messenger>,
    assistant: Option<Arc<dyn Assistant>>,
}

impl WhatsApp {
    /// `db` should be a small pool that nothing else uses.
    pub fn new(
        db: PgPool,
        clock: Clock,
        keys: Keys,
        messenger: Arc<dyn Messenger>,
        assistant: Option<Arc<dyn Assistant>>,
    ) -> Self {
        Self(Arc::new(Parts {
            db,
            clock,
            keys,
            messenger,
            assistant,
        }))
    }
}
