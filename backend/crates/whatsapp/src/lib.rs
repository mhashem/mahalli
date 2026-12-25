//! mahalli-whatsapp: talking to WhatsApp through Meta's Cloud API. It knows Meta's shapes and nothing of shops.
//!
//! In: [`signature`] says whether a call is Meta's, [`inbound`] what people wrote. Out: a [`Messenger`] sends a
//! [`Message`]. Beside them the [`Assistant`], which reads what our own words cannot.
//! docs/whatsapp.md says how to go live, and what of Meta's shapes is still to be checked.
mod assistant;
pub mod fake;
mod http;
pub mod inbound;
mod message;
mod messenger;
mod meta;
pub mod signature;

pub use assistant::{Assistant, AssistantError, Claude};
pub use message::{Message, one_line};
pub use messenger::{Messenger, SendError};
pub use meta::{MetaMessenger, MetaSettings};

/// What proves who calls whom.
pub struct Keys {
    /// Ours at Meta: an id, not a phone.
    pub phone_number_id: String,
    /// The phone that people write to, as E.164.
    pub phone: String,
    /// Meta signs each call with it.
    pub app_secret: String,
    /// Ours to make up. Meta says it once, when the webhook is set.
    pub verify_token: String,
}
