//! Who may see which branch in the owner portal.

use std::str::FromStr;

use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Role {
    /// Every branch of the account.
    Owner,
    /// The branches given, in the portal and at the till.
    Manager,
    /// The branches given, at the till only.
    Cashier,
}

impl Role {
    /// The name in JSON and in the database.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Owner => "owner",
            Self::Manager => "manager",
            Self::Cashier => "cashier",
        }
    }

    /// Whether this role signs in with phone and password. A cashier only has a pin at the till.
    #[must_use]
    pub const fn uses_portal(self) -> bool {
        matches!(self, Self::Owner | Self::Manager)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("not a role")]
pub struct NotARole;

impl FromStr for Role {
    type Err = NotARole;

    fn from_str(name: &str) -> Result<Self, NotARole> {
        [Self::Owner, Self::Manager, Self::Cashier]
            .into_iter()
            .find(|role| role.as_str() == name)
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

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Member {
    pub account: Uuid,
    pub role: Role,
    /// The branches given to this person. Not looked at for an owner.
    pub branches: Vec<Uuid>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Branch {
    pub account: Uuid,
    pub id: Uuid,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
pub enum Denied {
    /// Of another account: answer as if it did not exist.
    #[error("not found")]
    NotFound,
    /// Of the person's own account, but not given to them.
    #[error("forbidden")]
    Forbidden,
}

impl Member {
    pub fn may_see(&self, branch: Branch) -> Result<(), Denied> {
        if branch.account != self.account {
            return Err(Denied::NotFound);
        }
        let allowed = match self.role {
            Role::Owner => true,
            Role::Manager => self.branches.contains(&branch.id),
            Role::Cashier => false,
        };
        if allowed { Ok(()) } else { Err(Denied::Forbidden) }
    }
}
