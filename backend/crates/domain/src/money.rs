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
#[must_use]
pub const fn round_div(n: i64, by: i64) -> i64 {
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

/// What notes are worth in cents, to the nearest one.
#[must_use]
pub const fn worth(cash: Cash, rate: i64) -> i64 {
    round_div(cash.u * rate + cash.l * 100, rate)
}

/// Notes given for something due: how much of it they pay, and what goes back. After the dollars the lira price of the
/// rest, rounded as people are shown it, pays all of it, and so does the rounded price of the whole.
#[must_use]
pub fn pay_off(due: i64, paid: Cash, rate: i64) -> (i64, Cash) {
    let rest = due - paid.u;
    if rest <= 0 {
        (due, change(due, paid, rate))
    } else if paid.l >= to_lira(rest, rate) {
        (due, change(rest, Cash { u: 0, l: paid.l }, rate))
    } else if covers(due, paid, rate) {
        (due, Cash::default())
    } else {
        (worth(paid, rate).min(due), Cash::default())
    }
}

/// Dollars for a text to a person, as the till writes them. The marks keep the sign and the digits in order between
/// Arabic words.
#[must_use]
pub fn usd_text(cents: i64) -> String {
    let sign = if cents < 0 { "-" } else { "" };
    let cents = cents.unsigned_abs();
    format!(
        "\u{2066}{sign}${}.{:02}\u{2069}",
        grouped(cents / 100),
        cents % 100
    )
}

/// Lira for a text to a person, as the till writes them.
#[must_use]
pub fn lbp_text(lira: i64) -> String {
    let sign = if lira < 0 { "-" } else { "" };
    format!("\u{2066}{sign}{}\u{2069} ل.ل", grouped(lira.unsigned_abs()))
}

/// 1234567 as 1,234,567.
fn grouped(n: u64) -> String {
    let digits = n.to_string();
    let mut text = String::with_capacity(digits.len() + digits.len() / 3);
    for (place, digit) in digits.chars().enumerate() {
        if place > 0 && (digits.len() - place).is_multiple_of(3) {
            text.push(',');
        }
        text.push(digit);
    }
    text
}
