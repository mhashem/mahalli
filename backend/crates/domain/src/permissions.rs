//! Who may do what, by role.
use std::str::FromStr;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    Owner,
    Manager,
    Cashier,
}

impl Role {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Manager => "manager",
            Self::Cashier => "cashier",
        }
    }

    /// Whether this role works in a branch of its own account; `given` says the branch was given to the user.
    pub fn reaches_branch(self, given: bool) -> bool {
        self == Self::Owner || given
    }

    /// Whether this role signs in to the portal with phone and password. The others only have a pin at the till.
    pub fn uses_portal(self) -> bool {
        self != Self::Cashier
    }
}

#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[error("not a role")]
pub struct NotARole;

impl FromStr for Role {
    type Err = NotARole;

    fn from_str(name: &str) -> Result<Self, NotARole> {
        [Self::Owner, Self::Manager, Self::Cashier]
            .into_iter()
            .find(|r| r.as_str() == name)
            .ok_or(NotARole)
    }
}

/// For reading a role from a database row.
impl TryFrom<String> for Role {
    type Error = NotARole;

    fn try_from(name: String) -> Result<Self, NotARole> {
        name.parse()
    }
}
