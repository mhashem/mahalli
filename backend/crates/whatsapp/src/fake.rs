//! A messenger for tests, that keeps what it is given.
use std::sync::{Mutex, PoisonError};

use async_trait::async_trait;
use mahalli_domain::phone::Phone;

use crate::{Message, Messenger, SendError};

#[derive(Default)]
pub struct FakeMessenger(Mutex<Vec<(Phone, Message)>>);

impl FakeMessenger {
    /// What was sent since the last look.
    pub fn take(&self) -> Vec<(Phone, Message)> {
        std::mem::take(&mut *self.0.lock().unwrap_or_else(PoisonError::into_inner))
    }
}

#[async_trait]
impl Messenger for FakeMessenger {
    async fn send(&self, to: &Phone, message: &Message) -> Result<(), SendError> {
        let mut sent = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        sent.push((to.clone(), message.clone()));
        Ok(())
    }
}
