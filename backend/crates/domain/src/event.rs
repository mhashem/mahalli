//! Everything that happens in a shop, in the same JSON as `web/src/domain/events.ts`.

use serde::{Deserialize, Serialize};
use uuid::Uuid;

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
    DebtPaid {
        customer_id: String,
        amount: i64,
    },
    Spent {
        kind: String,
        amount: i64,
    },
    SupplierBilled {
        name: String,
        amount: i64,
    },
    SupplierPaid {
        name: String,
        amount: i64,
    },
    ShiftClosed {
        counted_u: i64,
        counted_l: i64,
    },
    Undone {
        event_id: Uuid,
    },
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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Options {
    pub print: bool,
    pub cashier_discount: bool,
    pub blind_count: bool,
}
