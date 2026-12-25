use std::time::Duration;

use async_trait::async_trait;
use mahalli_domain::phone::Phone;

use crate::Message;

#[async_trait]
pub trait Messenger: Send + Sync {
    async fn send(&self, to: &Phone, message: &Message) -> Result<(), SendError>;
}

/// The reason never holds a phone or a text, so it can go in the logs.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum SendError {
    #[error("not now: {why}")]
    NotNow { why: String, wait: Option<Duration> },
    /// It may have been taken: whoever sends it again may send it twice.
    #[error("unclear: {why}")]
    Unclear { why: String },
    #[error("refused: {why}")]
    Refused { why: String },
}
