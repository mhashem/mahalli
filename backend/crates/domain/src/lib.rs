//! The rules of a shop, with no IO: what can happen (`event`), what it adds up to (`state`), what the server takes
//! from a till (`check`), who may see what (`access`), what an account pays (`subscription`) and what an owner asks over
//! WhatsApp (`question`).
//!
//! `event`, `invoice`, `money` and `state` mirror `web/src/domain`. Both sides are tested on the files in `/fixtures`.

pub mod access;
pub mod check;
pub mod event;
pub mod invoice;
pub mod keyed;
pub mod money;
pub mod phone;
pub mod question;
pub mod state;
pub mod subscription;
pub mod waiting;
