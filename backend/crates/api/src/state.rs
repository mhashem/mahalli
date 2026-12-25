use std::sync::Arc;

use mahalli_store::PgPool;
use time::OffsetDateTime;

use crate::whatsapp::WhatsApp;

/// What every handler can reach.
#[derive(Clone)]
pub struct AppState {
    pub db: PgPool,
    pub clock: Clock,
    /// Whether requests come through our own proxy, whose `X-Forwarded-For` can then be believed.
    pub behind_proxy: bool,
    /// `None` without keys: then there is no webhook.
    pub whatsapp: Option<WhatsApp>,
}

/// Where "now" comes from, so tests can move time instead of waiting.
#[derive(Clone)]
pub struct Clock(Arc<dyn Fn() -> OffsetDateTime + Send + Sync>);

impl Clock {
    pub fn new(now: impl Fn() -> OffsetDateTime + Send + Sync + 'static) -> Self {
        Self(Arc::new(now))
    }

    pub fn system() -> Self {
        Self::new(OffsetDateTime::now_utc)
    }

    pub fn now(&self) -> OffsetDateTime {
        (self.0)()
    }
}
