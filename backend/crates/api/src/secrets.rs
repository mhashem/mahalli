//! Tokens, passwords and pins. What is stored is always a hash; the raw value exists only in one request.
use std::num::NonZeroU32;

use argon2::password_hash::phc::PasswordHash;
use argon2::{Argon2, PasswordHasher, PasswordVerifier};
use mahalli_store::users::Pin;
use ring::pbkdf2;
use sha2::{Digest, Sha256};
use tokio::sync::Semaphore;

use crate::error::{ApiError, Result};

pub type TokenHash = [u8; 32];

/// As many rounds as the till does when it checks a pin (docs/architecture.md, Identity).
const PIN_ROUNDS: NonZeroU32 = NonZeroU32::MIN.saturating_add(209_999);

/// Each hash takes 19 MB and a full core. A crowd at the door waits here instead of taking the memory.
static HASHING: Semaphore = Semaphore::const_new(4);

/// A new random token for a browser or a till, and the hash to store.
pub fn new_token() -> (String, TokenHash) {
    let token = hex::encode(rand::random::<[u8; 32]>());
    let hash = hash_token(&token);
    (token, hash)
}

/// Tokens are 256 random bits, so a plain SHA-256 cannot be guessed back.
pub fn hash_token(token: &str) -> TokenHash {
    Sha256::digest(token).into()
}

pub async fn hash_password(password: &str) -> Result<String> {
    let password = password.to_owned();
    slowly(move || argon2id(&password)).await?
}

/// Whether the password is right. With no hash to compare to it does the same work and says no, so the time
/// an answer takes does not tell whether a phone is known.
pub async fn is_password(password: String, hash: Option<String>) -> Result<bool> {
    slowly(move || match hash {
        Some(hash) => {
            let hash = PasswordHash::new(&hash).map_err(internal)?;
            Ok(Argon2::default()
                .verify_password(password.as_bytes(), &hash)
                .is_ok())
        }
        None => argon2id(&password).map(|_| false),
    })
    .await?
}

fn argon2id(password: &str) -> Result<String> {
    Ok(Argon2::default()
        .hash_password(password.as_bytes())
        .map_err(internal)?
        .to_string())
}

pub async fn hash_pin(pin: String) -> Result<Pin> {
    slowly(move || {
        let salt: [u8; 16] = rand::random();
        let mut hash = [0; 32];
        pbkdf2::derive(
            pbkdf2::PBKDF2_HMAC_SHA256,
            PIN_ROUNDS,
            &salt,
            pin.as_bytes(),
            &mut hash,
        );
        Pin { salt, hash }
    })
    .await
}

/// Runs work that would hold up every other request on a thread of its own.
async fn slowly<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> Result<T> {
    let turn = HASHING.acquire().await.map_err(internal)?;
    let work = move || {
        // Held here and not by the request: a caller who hangs up does not stop the work.
        let _turn = turn;
        work()
    };
    tokio::task::spawn_blocking(work).await.map_err(internal)
}

fn internal(error: impl std::fmt::Display) -> ApiError {
    tracing::error!(%error, "hashing");
    ApiError::Internal
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering::SeqCst};
    use std::time::Duration;

    use super::slowly;

    #[tokio::test(flavor = "multi_thread")]
    async fn a_caller_who_hangs_up_still_holds_a_place() {
        static RUNNING: AtomicUsize = AtomicUsize::new(0);
        static MOST: AtomicUsize = AtomicUsize::new(0);
        for _ in 0..20 {
            let call = tokio::spawn(slowly(|| {
                MOST.fetch_max(RUNNING.fetch_add(1, SeqCst) + 1, SeqCst);
                std::thread::sleep(Duration::from_millis(100));
                RUNNING.fetch_sub(1, SeqCst);
            }));
            tokio::time::sleep(Duration::from_millis(5)).await;
            call.abort();
        }
        assert!((1..=4).contains(&MOST.load(SeqCst)), "{MOST:?} at once");
    }
}
