//! Whether a call comes from Meta. Both compares take the same time wherever the first difference is.
use hmac::{Hmac, KeyInit, Mac};
use sha2::Sha256;
use subtle::ConstantTimeEq;

/// `header` is `X-Hub-Signature-256`: `sha256=` and the HMAC of the body, as it came, in hex.
#[must_use]
pub fn is_signed(secret: &str, body: &[u8], header: Option<&str>) -> bool {
    let signature = header.and_then(|h| h.strip_prefix("sha256=")).map(hex::decode);
    let (Some(Ok(signature)), Ok(mac)) = (signature, Hmac::<Sha256>::new_from_slice(secret.as_bytes()))
    else {
        return false;
    };
    mac.chain_update(body).verify_slice(&signature).is_ok()
}

#[must_use]
pub fn is_same(ours: &str, theirs: &str) -> bool {
    ours.as_bytes().ct_eq(theirs.as_bytes()).into()
}
