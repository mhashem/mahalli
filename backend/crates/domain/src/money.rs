//! Dollars are whole cents and lira are whole pounds. The arithmetic is exact for the amounts `check` lets in; a rate
//! is at least 1.

use serde::{Deserialize, Serialize};

const LIRA_STEP: i64 = 1000;
/// Hundredths of a lira in one step: `cents * rate` is in hundredths of a lira.
const STEP: i64 = LIRA_STEP * 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
pub struct Cash {
    /// Cents.
    pub u: i64,
    /// Lira.
    pub l: i64,
}

/// `n / by` to the nearest whole, a half going up. For `n` of zero or more.
pub(crate) const fn round_div(n: i64, by: i64) -> i64 {
    (n + by / 2) / by
}

/// The price in lira to the nearest thousand, as the customer is shown it.
#[must_use]
pub const fn to_lira(cents: i64, rate: i64) -> i64 {
    round_div(cents * rate, STEP) * LIRA_STEP
}

/// What was given beyond the rounded lira price, in hundredths of a lira.
const fn over_in_lira(due: i64, paid: Cash, rate: i64) -> i64 {
    paid.u * rate + (paid.l - to_lira(due, rate)) * 100
}

/// Enough when the dollars cover it, or when everything given covers the rounded lira price.
#[must_use]
pub const fn covers(due: i64, paid: Cash, rate: i64) -> bool {
    paid.u >= due || over_in_lira(due, paid, rate) >= 0
}

/// Change: whole dollars, and what is left in lira to the nearest thousand.
#[must_use]
pub fn change(due: i64, paid: Cash, rate: i64) -> Cash {
    if paid.l > 0 {
        let over = over_in_lira(due, paid, rate).max(0);
        let dollar = rate * 100;
        return Cash {
            u: over / dollar * 100,
            l: round_div(over % dollar, STEP) * LIRA_STEP,
        };
    }
    let over = (paid.u - due).max(0);
    Cash {
        u: over / 100 * 100,
        l: to_lira(over % 100, rate),
    }
}
