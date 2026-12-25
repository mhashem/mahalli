//! What the server takes from a till. It looks at one event alone, so it can only refuse what can never be right, or
//! put off what is too early; whether an undo may happen depends on other events and is the caller's to decide.

use std::ops::RangeInclusive;

use serde::Deserialize;
use serde_json::Value;
use thiserror::Error;

use crate::event::{Body, ItemInfo, Line, Notes, Pay, ShopEvent, Sold};
use crate::money::{Cash, change, covers, pay_off, round_div, worth};

/// A million dollars. The limits also keep every sum of one event exact, here in `i64` and on the till below 2^53.
pub const MAX_CENTS: i64 = 100_000_000;
pub const MAX_LIRA: i64 = 1_000_000_000_000;
/// Lira for a dollar.
pub const MAX_RATE: i64 = 10_000_000;
pub const MAX_QTY: i64 = 1_000_000;
/// A till's number times a million plus its counter. The ten digits that fit in the code on a receipt.
pub const MAX_NO: i64 = 9_999_999_999;
pub const MAX_LINES: usize = 500;
/// Characters in an id a till makes, or in a barcode.
pub const MAX_ID: usize = 64;
/// Characters in a name or a kind of expense.
pub const MAX_NAME: usize = 200;
/// How far ahead a till's clock may be.
pub const MAX_AHEAD_MS: i64 = 86_400_000;

/// Why an event is not taken: never, or for [`Rejection::Ahead`] not yet. The text is for logs and the till's list of refused events, in English.
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum Rejection {
    /// Also an unknown type, and an amount that is not whole.
    #[error("shape: {0}")]
    Shape(String),
    #[error("time: before 1970")]
    Time,
    /// The one reason that passes: its time comes. An event has it only when nothing else is wrong, so it comes along.
    #[error("time: more than a day ahead")]
    Ahead(Box<ShopEvent>),
    #[error("{0}: too long, empty, or holds a zero character")]
    Text(&'static str),
    #[error("{0}: out of range")]
    Amount(&'static str),
    #[error("lines: none, or more than 500")]
    Lines,
    #[error("total: not the lines less the discount")]
    Total,
    #[error("paid: less than due, or cash on a card or a debt")]
    Paid,
    #[error("change: not what is due back")]
    Change,
    #[error("notes: not worth the amount, or not the change")]
    Notes,
    #[error("customerId: a debt needs a customer")]
    Debtor,
}

/// Reads one event from its JSON text. Text that is not JSON, such as half an emoji, is a bad shape too.
pub fn read_text(json: &str, now: i64) -> Result<ShopEvent, Rejection> {
    let value: Value = serde_json::from_str(json).map_err(|e| Rejection::Shape(e.to_string()))?;
    read(&value, now)
}

/// Reads one event as a till sent it and checks it. `now` is the server's clock in Unix milliseconds.
pub fn read(json: &Value, now: i64) -> Result<ShopEvent, Rejection> {
    let event = ShopEvent::deserialize(json).map_err(|e| Rejection::Shape(e.to_string()))?;
    if event.at < 0 {
        return Err(Rejection::Time);
    }
    limits(&event.body).into_iter().try_for_each(Limit::check)?;
    check_sums(&event.body)?;
    if event.at > now + MAX_AHEAD_MS {
        return Err(Rejection::Ahead(Box::new(event)));
    }
    Ok(event)
}

/// One field of an event and what it may hold.
enum Limit<'a> {
    Text(&'static str, &'a str, RangeInclusive<usize>),
    Amount(&'static str, i64, RangeInclusive<i64>),
}

impl Limit<'_> {
    fn check(self) -> Result<(), Rejection> {
        match self {
            // PostgreSQL cannot store a zero character, so such an event would fail for ever
            Limit::Text(field, text, size)
                if !size.contains(&text.chars().count()) || text.contains('\0') =>
            {
                Err(Rejection::Text(field))
            }
            Limit::Amount(field, n, range) if !range.contains(&n) => Err(Rejection::Amount(field)),
            _ => Ok(()),
        }
    }
}

const fn id<'a>(field: &'static str, text: &'a str) -> Limit<'a> {
    Limit::Text(field, text, 1..=MAX_ID)
}
const fn name<'a>(field: &'static str, text: &'a str) -> Limit<'a> {
    Limit::Text(field, text, 0..=MAX_NAME)
}
const fn cents(field: &'static str, n: i64) -> Limit<'static> {
    Limit::Amount(field, n, 0..=MAX_CENTS)
}
const fn lira(field: &'static str, n: i64) -> Limit<'static> {
    Limit::Amount(field, n, 0..=MAX_LIRA)
}
const fn rate(n: i64) -> Limit<'static> {
    Limit::Amount("rate", n, 1..=MAX_RATE)
}
const fn qty(n: i64, least: i64) -> Limit<'static> {
    Limit::Amount("qty", n, least..=MAX_QTY)
}

fn limits(body: &Body) -> Vec<Limit<'_>> {
    match body {
        Body::BranchOpened {
            name: n,
            rate: r,
            open_u,
            open_l,
        } => {
            vec![
                name("name", n),
                rate(*r),
                cents("openU", *open_u),
                lira("openL", *open_l),
            ]
        }
        Body::RateSet { rate: r } => vec![rate(*r)],
        Body::ItemSaved { item } => item_limits(item),
        Body::ItemRemoved { item_id } => vec![id("itemId", item_id)],
        Body::StockCounted { item_id, qty: n } | Body::StockReceived { item_id, qty: n } => {
            vec![id("itemId", item_id), qty(*n, 0)]
        }
        Body::CustomerSaved { customer_id, name: n } => vec![id("customerId", customer_id), name("name", n)],
        Body::Sold(sold) => sold_limits(sold),
        Body::Refunded { sale_id } => vec![id("saleId", sale_id)],
        Body::DebtPaid { .. }
        | Body::DebtBefore { .. }
        | Body::Spent { .. }
        | Body::SupplierBilled { .. }
        | Body::SupplierPaid { .. }
        | Body::CashTaken { .. } => money_limits(body),
        Body::ShiftClosed { counted_u, counted_l } => {
            vec![cents("countedU", *counted_u), lira("countedL", *counted_l)]
        }
        Body::OptionsSet { .. } | Body::Undone { .. } => vec![],
    }
}

fn money_limits(body: &Body) -> Vec<Limit<'_>> {
    match body {
        Body::DebtPaid {
            customer_id,
            amount,
            notes,
        } => with_notes(id("customerId", customer_id), *amount, notes.as_ref()),
        Body::Spent { kind, amount, notes } => with_notes(name("kind", kind), *amount, notes.as_ref()),
        Body::SupplierPaid {
            name: n,
            amount,
            notes,
        } => with_notes(name("name", n), *amount, notes.as_ref()),
        Body::SupplierBilled {
            name: n,
            amount,
            rate: r,
        } => {
            let mut all = vec![name("name", n), cents("amount", *amount)];
            all.extend(r.map(rate));
            all
        }
        Body::DebtBefore {
            customer_id,
            amount,
            owed_u,
            owed_l,
            rate: r,
        } => vec![
            id("customerId", customer_id),
            cents("amount", *amount),
            cents("owedU", *owed_u),
            lira("owedL", *owed_l),
            rate(*r),
        ],
        Body::CashTaken {
            took_u,
            took_l,
            note,
            rate: r,
        } => vec![
            cents("tookU", *took_u),
            lira("tookL", *took_l),
            name("note", note),
            rate(*r),
        ],
        _ => vec![],
    }
}

fn with_notes<'a>(what: Limit<'a>, amount: i64, notes: Option<&Notes>) -> Vec<Limit<'a>> {
    let mut all = vec![what, cents("amount", amount)];
    if let Some(n) = notes {
        all.extend([
            cents("paidU", n.paid_u),
            lira("paidL", n.paid_l),
            cents("backU", n.back_u),
            lira("backL", n.back_l),
            rate(n.rate),
        ]);
    }
    all
}

fn item_limits(item: &ItemInfo) -> Vec<Limit<'_>> {
    vec![
        id("id", &item.id),
        name("name", &item.name),
        Limit::Text("barcode", &item.barcode, 0..=MAX_ID),
        cents("price", item.price),
        cents("cost", item.cost),
        Limit::Amount("min", item.min, 0..=MAX_QTY),
    ]
}

fn sold_limits(sold: &Sold) -> Vec<Limit<'_>> {
    let mut all = vec![
        id("saleId", &sold.sale_id),
        Limit::Amount("no", sold.no, 1..=MAX_NO),
        Limit::Amount("discount", sold.discount, 0..=100),
        cents("total", sold.total),
        rate(sold.rate),
        cents("paidU", sold.paid_u),
        lira("paidL", sold.paid_l),
        cents("backU", sold.back_u),
        lira("backL", sold.back_l),
    ];
    all.extend(sold.customer_id.iter().map(|c| id("customerId", c)));
    all.extend(sold.lines.iter().flat_map(line_limits));
    all
}

fn line_limits(line: &Line) -> [Limit<'_>; 5] {
    [
        id("itemId", &line.item_id),
        name("name", &line.name),
        qty(line.qty, 1),
        cents("price", line.price),
        cents("cost", line.cost),
    ]
}

/// The amounts of one event that must agree. Its fields are within their limits by now, so nothing here can overflow.
fn check_sums(body: &Body) -> Result<(), Rejection> {
    match body {
        Body::Sold(sold) => check_sold(sold),
        Body::DebtPaid {
            amount,
            notes: Some(notes),
            ..
        }
        | Body::Spent {
            amount,
            notes: Some(notes),
            ..
        }
        | Body::SupplierPaid {
            amount,
            notes: Some(notes),
            ..
        } => check_notes(*amount, notes),
        Body::DebtBefore {
            amount,
            owed_u,
            owed_l,
            rate,
            ..
        } if *amount
            != worth(
                Cash {
                    u: *owed_u,
                    l: *owed_l,
                },
                *rate,
            ) =>
        {
            Err(Rejection::Notes)
        }
        _ => Ok(()),
    }
}

/// The notes paid the whole of something that was due, and the change is exact; or a part of it, without change.
fn check_notes(amount: i64, notes: &Notes) -> Result<(), Rejection> {
    let all_of_it = pay_off(amount, notes.paid(), notes.rate) == (amount, notes.back());
    let a_part = notes.back() == Cash::default() && worth(notes.paid(), notes.rate) == amount;
    if all_of_it || a_part {
        Ok(())
    } else {
        Err(Rejection::Notes)
    }
}

/// The sums of a sale. Its fields are within their limits by now, so nothing here can overflow.
fn check_sold(sold: &Sold) -> Result<(), Rejection> {
    if sold.lines.is_empty() || sold.lines.len() > MAX_LINES {
        return Err(Rejection::Lines);
    }
    let full: i64 = sold.lines.iter().map(|l| l.qty * l.price).sum();
    if sold.total != round_div(full * (100 - sold.discount), 100) {
        return Err(Rejection::Total);
    }
    check_paid(sold)
}

fn check_paid(sold: &Sold) -> Result<(), Rejection> {
    let paid = Cash {
        u: sold.paid_u,
        l: sold.paid_l,
    };
    let back = Cash {
        u: sold.back_u,
        l: sold.back_l,
    };
    let no_cash = paid == Cash::default() && back == Cash::default();
    match sold.pay {
        Pay::Card | Pay::Debt if !no_cash => Err(Rejection::Paid),
        Pay::Debt if sold.customer_id.is_none() => Err(Rejection::Debtor),
        Pay::Card | Pay::Debt => Ok(()),
        Pay::Usd | Pay::Lbp if !covers(sold.total, paid, sold.rate) => Err(Rejection::Paid),
        Pay::Usd | Pay::Lbp if back != change(sold.total, paid, sold.rate) => Err(Rejection::Change),
        Pay::Usd | Pay::Lbp => Ok(()),
    }
}
