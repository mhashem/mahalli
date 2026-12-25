//! Everything that happens in a shop, in the same JSON as `web/src/domain/events.ts`.

use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::money::{Cash, round_div};

/// `id` is made on the device, so sending twice is safe. `by` is the user's id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShopEvent {
    pub id: Uuid,
    /// Unix milliseconds by the till's clock.
    pub at: i64,
    pub by: Uuid,
    #[serde(flatten)]
    pub body: Body,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Body {
    BranchOpened {
        name: String,
        rate: i64,
        open_u: i64,
        open_l: i64,
    },
    RateSet {
        rate: i64,
    },
    OptionsSet {
        options: Options,
    },
    ItemSaved {
        item: ItemInfo,
    },
    ItemRemoved {
        item_id: String,
    },
    StockCounted {
        item_id: String,
        qty: i64,
    },
    StockReceived {
        item_id: String,
        qty: i64,
    },
    CustomerSaved {
        customer_id: String,
        name: String,
    },
    Sold(Sold),
    Refunded {
        sale_id: String,
    },
    /// Without notes, here and below: from a till that knew only dollars, so `amount` is what moved.
    DebtPaid {
        customer_id: String,
        amount: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        notes: Option<Notes>,
    },
    /// Owed since before the shop had us, or for something that was not sold here. The drawer has no part in it.
    DebtBefore {
        customer_id: String,
        amount: i64,
        /// As it was typed, in either currency or both.
        owed_u: i64,
        owed_l: i64,
        rate: i64,
    },
    Spent {
        kind: String,
        amount: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        notes: Option<Notes>,
    },
    SupplierBilled {
        name: String,
        amount: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        rate: Option<i64>,
    },
    SupplierPaid {
        name: String,
        amount: i64,
        #[serde(skip_serializing_if = "Option::is_none")]
        notes: Option<Notes>,
    },
    /// The owner takes money home: not an expense.
    CashTaken {
        took_u: i64,
        took_l: i64,
        note: String,
        rate: i64,
    },
    ShiftClosed {
        counted_u: i64,
        counted_l: i64,
    },
    Undone {
        event_id: Uuid,
    },
}

/// What went over the counter for an amount in dollars, and the rate of that moment.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Notes {
    pub paid_u: i64,
    pub paid_l: i64,
    pub back_u: i64,
    pub back_l: i64,
    pub rate: i64,
}

impl Notes {
    /// An amount that was all dollars.
    #[must_use]
    pub const fn dollars(amount: i64, rate: i64) -> Self {
        Self {
            paid_u: amount,
            paid_l: 0,
            back_u: 0,
            back_l: 0,
            rate,
        }
    }

    #[must_use]
    pub const fn paid(&self) -> Cash {
        Cash {
            u: self.paid_u,
            l: self.paid_l,
        }
    }

    #[must_use]
    pub const fn back(&self) -> Cash {
        Cash {
            u: self.back_u,
            l: self.back_l,
        }
    }

    /// What changed hands in the end. One of the two can be below zero: lira came in and dollars went back.
    #[must_use]
    pub const fn moved(&self) -> Cash {
        Cash {
            u: self.paid_u - self.back_u,
            l: self.paid_l - self.back_l,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sold {
    pub sale_id: String,
    pub no: i64,
    pub lines: Vec<Line>,
    /// Percent.
    pub discount: i64,
    pub total: i64,
    pub rate: i64,
    pub pay: Pay,
    pub customer_id: Option<String>,
    pub paid_u: i64,
    pub paid_l: i64,
    pub back_u: i64,
    pub back_l: i64,
}

impl Sold {
    /// What each line brought after the discount. They add up to `total` exactly: a cent that rounding leaves over goes
    /// to the line that reaches it.
    #[must_use]
    pub fn line_totals(&self) -> Vec<i64> {
        let due = |full: i64| round_div(full * (100 - self.discount), 100);
        let mut full = 0;
        let mut totals = Vec::with_capacity(self.lines.len());
        for line in &self.lines {
            let before = due(full);
            full += line.qty * line.price;
            totals.push(due(full) - before);
        }
        totals
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Line {
    pub item_id: String,
    pub name: String,
    pub qty: i64,
    pub price: i64,
    pub cost: i64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Pay {
    Usd,
    Lbp,
    Card,
    Debt,
}

impl Pay {
    /// The name in JSON and in the database.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Usd => "usd",
            Self::Lbp => "lbp",
            Self::Card => "card",
            Self::Debt => "debt",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Error)]
#[error("not a way to pay")]
pub struct NotAPay;

/// For reading it from a database row.
impl TryFrom<String> for Pay {
    type Error = NotAPay;

    fn try_from(name: String) -> Result<Self, NotAPay> {
        [Self::Usd, Self::Lbp, Self::Card, Self::Debt]
            .into_iter()
            .find(|pay| pay.as_str() == name)
            .ok_or(NotAPay)
    }
}

/// What people edit about an item. How many are left is counted from events.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ItemInfo {
    pub id: String,
    pub name: String,
    pub cat: Category,
    pub price: i64,
    pub cost: i64,
    pub min: i64,
    pub barcode: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Category {
    Bakery,
    Dairy,
    Drinks,
    Food,
    Clean,
    Other,
}

impl Category {
    /// The name in JSON and in the database.
    #[must_use]
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::Bakery => "bakery",
            Self::Dairy => "dairy",
            Self::Drinks => "drinks",
            Self::Food => "food",
            Self::Clean => "clean",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub print: bool,
    pub cashier_discount: bool,
    pub blind_count: bool,
}
