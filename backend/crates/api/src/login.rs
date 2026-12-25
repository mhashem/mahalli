//! Checking a password, with the limit on guesses that every way in shares.
use mahalli_store::attempts::{self, Limit};

use crate::error::Result;
use crate::extract::ClientAddress;
use crate::secrets;
use crate::state::AppState;

/// Failed sign-ins in 15 minutes. Phone networks here put many people behind one address, so an address
/// gets more room than a phone.
const FAILURES_PER_PHONE: i64 = 5;
const FAILURES_PER_ADDRESS: i64 = 30;

/// Sign-ups in 15 minutes, those that were refused too.
const SIGN_UPS_PER_ADDRESS: i64 = 30;

/// Where a phone and password are typed. Each counts its phones apart, so guesses at one do not lock a person
/// out of the other; an address has one count over both.
pub enum Door {
    Portal,
    Admin,
}

/// Whether the password fits `hash`. Counts the failure when it does not, or when there is no hash because
/// nobody has this phone.
pub async fn prove(
    app: &AppState,
    address: &ClientAddress,
    door: Door,
    phone: &str,
    password: String,
    hash: Option<String>,
) -> Result<bool> {
    let by_phone = match door {
        Door::Portal => format!("phone:{phone}"),
        Door::Admin => format!("admin:{phone}"),
    };
    let limits = [
        Limit {
            key: by_phone.clone(),
            most: FAILURES_PER_PHONE,
        },
        Limit {
            key: format!("address:{}", address.0),
            most: FAILURES_PER_ADDRESS,
        },
    ];
    let attempt = attempts::begin(&app.db, &limits, app.clock.now()).await?;
    let right = secrets::is_password(password, hash).await?;
    if right {
        attempts::forgive(&app.db, &attempt, &by_phone).await?;
    }
    Ok(right)
}

/// Counts a sign-up, and stops an address that sends them without end.
pub async fn count_sign_up(app: &AppState, address: &ClientAddress) -> Result<()> {
    let limit = Limit {
        key: format!("signup:{}", address.0),
        most: SIGN_UPS_PER_ADDRESS,
    };
    attempts::begin(&app.db, &[limit], app.clock.now()).await?;
    Ok(())
}
