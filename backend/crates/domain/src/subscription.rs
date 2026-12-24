//! What an account pays, and where it stands. Every amount comes from the plan: none is written here.
//! Times are Unix milliseconds, and `until` is the first moment that no longer counts.

use serde::{Deserialize, Serialize};

use crate::money::round_div;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub base_cents: i64,
    pub per_branch_cents: i64,
    pub per_user_cents: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Discount {
    /// 0 to 100.
    pub pct: i64,
    pub until: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Status {
    Trial,
    Active,
    Late,
}

/// Cents for a month, for the active branches and users. A half cent goes up.
#[must_use]
pub fn monthly(plan: &Plan, branches: i64, users: i64, discount: Option<&Discount>, now: i64) -> i64 {
    let full = plan.base_cents + plan.per_branch_cents * branches + plan.per_user_cents * users;
    let pct = discount.filter(|d| now < d.until).map_or(0, |d| d.pct);
    round_div(full * (100 - pct), 100)
}

#[must_use]
pub fn status(trial_ends: i64, paid_until: Option<i64>, now: i64) -> Status {
    if now < trial_ends {
        Status::Trial
    } else if paid_until.is_some_and(|until| now < until) {
        Status::Active
    } else {
        Status::Late
    }
}
