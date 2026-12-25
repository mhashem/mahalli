use std::time::Duration;

use mahalli_domain::access::Denied;

pub type Result<T> = std::result::Result<T, Error>;

/// PostgreSQL's code for a lock that did not come in time.
const LOCK_TIMEOUT: &str = "55P03";

#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// It is not there, or it is another account's: the caller must not learn which.
    #[error("not found")]
    NotFound,
    /// The caller's own account has it, but this user may not reach it.
    #[error("not allowed for this user")]
    Forbidden,
    #[error("another user has this phone")]
    PhoneTaken,
    #[error("an account keeps at least one active owner")]
    LastOwner,
    /// A portal user without phone or password, or a cashier without a pin or with a password.
    #[error("the user lacks what the role needs")]
    IncompleteUser,
    /// Between the check of a password and its use, someone changed it or turned the user off.
    #[error("the password that was checked no longer holds")]
    PasswordChanged,
    /// What a till says it had last is not there: the database was put back from a backup.
    #[error("the branch's list of events is not the one the till pulled")]
    LogChanged,
    #[error("the plan is not given any more")]
    PlanRetired,
    #[error("a discount needs an end")]
    EndlessDiscount,
    #[error("the offer has given more places than that")]
    OfferTaken,
    /// Someone else holds what this needs for too long.
    #[error("busy")]
    Busy,
    /// All connections are taken, or PostgreSQL did not answer in time.
    #[error("the database has no room")]
    Unavailable,
    #[error("too many attempts")]
    TooMany { wait: Duration },
    #[error(transparent)]
    Database(sqlx::Error),
}

/// Rules that the schema keeps come back as the error they mean, so they are written once.
impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Self {
        if matches!(error, sqlx::Error::PoolTimedOut) {
            return Self::Unavailable;
        }
        if error.as_database_error().and_then(|e| e.code()).as_deref() == Some(LOCK_TIMEOUT) {
            return Self::Busy;
        }
        match error.as_database_error().and_then(|e| e.constraint()) {
            Some("users_phone_key" | "platform_admins_phone_key") => Self::PhoneTaken,
            Some("users_portal_needs_password" | "users_cashier_has_pin_only") => Self::IncompleteUser,
            Some("subscriptions_discount_has_an_end") => Self::EndlessDiscount,
            Some("launch_offer_check") => Self::OfferTaken,
            // The id is a payment of another account, or it would have been seen before.
            Some("payments_pkey") => Self::NotFound,
            _ => Self::Database(error),
        }
    }
}

impl From<Denied> for Error {
    fn from(denied: Denied) -> Self {
        match denied {
            Denied::NotFound => Self::NotFound,
            Denied::Forbidden => Self::Forbidden,
        }
    }
}
