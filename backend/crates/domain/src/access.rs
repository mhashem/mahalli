//! Who may see which branch in the owner portal.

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
