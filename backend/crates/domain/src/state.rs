//! What the events of a branch add up to: the same sum as `web/src/domain/state.ts`, to the cent.

mod money;

use std::collections::HashSet;

use indexmap::IndexMap;
use serde::{Serialize, Serializer};
use uuid::Uuid;

use crate::event::{Body, ItemInfo, Notes, Options, Pay, ShopEvent, Sold};
use crate::invoice::invoice_label;
use crate::keyed::Keyed;
use crate::money::Cash;

/// Written as the till writes it: the maps become lists, in the order things were first seen.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct State {
    pub shop: Option<String>,
    pub rate: i64,
    pub options: Options,
    /// By item id.
    pub items: Keyed<Item>,
    /// By customer id.
    #[serde(serialize_with = "as_list")]
    pub customers: IndexMap<String, Customer>,
    /// By sale id.
    #[serde(serialize_with = "as_list")]
    pub sales: IndexMap<String, Sale>,
    pub spent: Vec<Expense>,
    /// By name.
    #[serde(serialize_with = "as_list")]
    pub suppliers: IndexMap<String, Supplier>,
    pub taken: Vec<Taken>,
    pub drawer: Drawer,
    pub shifts: Vec<Shift>,
    pub last_no: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Item {
    #[serde(flatten)]
    pub info: ItemInfo,
    /// `None`: never counted.
    pub stock: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Customer {
    pub id: String,
    pub name: String,
    pub moves: Vec<Move>,
    pub balance: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Move {
    pub text: String,
    pub amount: i64,
    pub at: i64,
    /// Of that moment, here and below. An event from a till that did not write it has the one that held then.
    pub rate: i64,
    /// What was handed over. Only a payment has them.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub notes: Option<Notes>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "type", rename = "sold")]
pub struct Sale {
    pub id: Uuid,
    pub at: i64,
    pub by: Uuid,
    #[serde(flatten)]
    pub sold: Sold,
    pub refunded: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Expense {
    pub kind: String,
    pub amount: i64,
    pub at: i64,
    pub rate: i64,
}

/// Cash that went out of the drawer without being an expense.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Taken {
    pub u: i64,
    pub l: i64,
    pub note: String,
    pub at: i64,
    pub rate: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Supplier {
    pub name: String,
    pub owed: i64,
    pub moves: Vec<Move>,
}

#[derive(Debug, Clone, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Drawer {
    pub open_u: i64,
    pub open_l: i64,
    pub sales_u: i64,
    pub sales_l: i64,
    pub debts_u: i64,
    pub debts_l: i64,
    pub out_u: i64,
    pub out_l: i64,
    pub taken_u: i64,
    pub taken_l: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shift {
    pub at: i64,
    pub by: Uuid,
    pub expected_u: i64,
    pub expected_l: i64,
    pub counted_u: i64,
    pub counted_l: i64,
    pub taken_u: i64,
    pub taken_l: i64,
}

fn as_list<V: Serialize, S: Serializer>(map: &IndexMap<String, V>, to: S) -> Result<S::Ok, S::Error> {
    to.collect_seq(map.values())
}

impl Default for State {
    fn default() -> Self {
        Self {
            shop: None,
            rate: 0,
            options: Options {
                print: false,
                cashier_discount: true,
                blind_count: true,
            },
            items: Keyed::default(),
            customers: IndexMap::new(),
            sales: IndexMap::new(),
            spent: Vec::new(),
            suppliers: IndexMap::new(),
            taken: Vec::new(),
            drawer: Drawer::default(),
            shifts: Vec::new(),
            last_no: 1000,
        }
    }
}

impl Drawer {
    fn opened(open_u: i64, open_l: i64) -> Self {
        Self {
            open_u,
            open_l,
            ..Self::default()
        }
    }

    /// What must be in it.
    #[must_use]
    pub const fn expected(&self) -> Cash {
        Cash {
            u: self.open_u + self.sales_u + self.debts_u - self.out_u - self.taken_u,
            l: self.open_l + self.sales_l + self.debts_l - self.out_l - self.taken_l,
        }
    }
}

/// Adds the events up, in the order given. A repeated id counts once, and an undone event does not count at all.
#[must_use]
pub fn fold(events: &[ShopEvent]) -> State {
    let undone: HashSet<Uuid> = events
        .iter()
        .filter_map(|e| {
            if let Body::Undone { event_id } = e.body {
                Some(event_id)
            } else {
                None
            }
        })
        .collect();
    let mut seen = HashSet::with_capacity(events.len());
    let mut state = State::default();
    for event in events.iter().filter(|e| seen.insert(e.id)) {
        if undone.contains(&event.id) {
            state.keep_number(event);
        } else {
            state.apply(event);
        }
    }
    state
}

impl State {
    /// One more event. It does not know the ids it has seen, and an `undone` changes nothing here: for a repeat or an
    /// undo, `fold` the whole list again.
    pub fn apply(&mut self, event: &ShopEvent) {
        self.keep_number(event);
        let at = event.at;
        match &event.body {
            Body::BranchOpened {
                name,
                rate,
                open_u,
                open_l,
            } => {
                self.shop = Some(name.clone());
                self.rate = *rate;
                self.drawer = Drawer::opened(*open_u, *open_l);
            }
            Body::RateSet { rate } => self.rate = *rate,
            Body::OptionsSet { options } => self.options = options.clone(),
            Body::ItemSaved { item } => self.save_item(item),
            Body::ItemRemoved { item_id } => {
                self.items.remove(item_id);
            }
            Body::StockCounted { item_id, qty } => self.set_stock(item_id, |_| Some(*qty)),
            Body::StockReceived { item_id, qty } => {
                self.set_stock(item_id, |old| Some(old.unwrap_or(0) + qty));
            }
            Body::CustomerSaved { customer_id, name } => self.save_customer(customer_id, name),
            Body::Sold(sold) => self.sell(event, sold),
            Body::Refunded { sale_id } => self.refund(sale_id, at),
            Body::DebtPaid { .. }
            | Body::DebtBefore { .. }
            | Body::Spent { .. }
            | Body::SupplierBilled { .. }
            | Body::SupplierPaid { .. }
            | Body::CashTaken { .. } => self.move_money(&event.body, at),
            Body::ShiftClosed { counted_u, counted_l } => self.close_shift(event, *counted_u, *counted_l),
            Body::Undone { .. } => {}
        }
    }

    /// An undone sale's number is never given again.
    pub fn keep_number(&mut self, event: &ShopEvent) {
        if let Body::Sold(sold) = &event.body {
            self.last_no = self.last_no.max(sold.no);
        }
    }

    fn save_item(&mut self, info: &ItemInfo) {
        let stock = self.items.get(&info.id).and_then(|old| old.stock);
        self.items.insert(
            info.id.clone(),
            Item {
                info: info.clone(),
                stock,
            },
        );
    }

    fn set_stock(&mut self, item_id: &str, next: impl Fn(Option<i64>) -> Option<i64>) {
        if let Some(item) = self.items.get_mut(item_id) {
            item.stock = next(item.stock);
        }
    }

    fn save_customer(&mut self, id: &str, name: &str) {
        let new = || Customer {
            id: id.to_owned(),
            name: String::new(),
            moves: Vec::new(),
            balance: 0,
        };
        name.clone_into(&mut self.customers.entry(id.to_owned()).or_insert_with(new).name);
    }

    fn sell(&mut self, event: &ShopEvent, sold: &Sold) {
        if self.sales.contains_key(&sold.sale_id) {
            return;
        }
        let sale = Sale {
            id: event.id,
            at: event.at,
            by: event.by,
            sold: sold.clone(),
            refunded: false,
        };
        self.sales.insert(sold.sale_id.clone(), sale);
        self.settle(sold, 1, format!("فاتورة {}", invoice_label(sold.no)), event.at);
    }

    fn refund(&mut self, sale_id: &str, at: i64) {
        let Some(sale) = self.sales.get_mut(sale_id).filter(|sale| !sale.refunded) else {
            return;
        };
        sale.refunded = true;
        let sold = sale.sold.clone();
        self.settle(&sold, -1, format!("رجّع {}", invoice_label(sold.no)), at);
    }

    /// Takes out a sale that was not refunded, with the money, stock and debt it moved. Right only when nothing after
    /// it had to do with the same sale, items, customer or drawer, and its line in the customer's moves stays: in any
    /// other case `fold` the whole list again.
    pub fn unsell(&mut self, sale_id: &str) {
        if let Some(sale) = self.sales.shift_remove(sale_id) {
            self.settle(&sale.sold, -1, String::new(), sale.at);
        }
    }

    /// Adds the money and the debt of a sale (`sign` 1), or takes them away again for a refund (`sign` -1).
    fn settle(&mut self, sold: &Sold, sign: i64, text: String, at: i64) {
        for line in &sold.lines {
            self.set_stock(&line.item_id, |old| old.map(|n| n - sign * line.qty));
        }
        if let (Pay::Debt, Some(customer_id)) = (sold.pay, &sold.customer_id) {
            let amount = sign * sold.total;
            let rate = sold.rate;
            self.move_debt(
                customer_id,
                Move {
                    text,
                    amount,
                    at,
                    rate,
                    notes: None,
                },
            );
        }
        self.drawer.sales_u += sign * (sold.paid_u - sold.back_u);
        self.drawer.sales_l += sign * (sold.paid_l - sold.back_l);
    }

    fn move_debt(&mut self, customer_id: &str, one: Move) {
        if let Some(customer) = self.customers.get_mut(customer_id) {
            customer.balance += one.amount;
            customer.moves.push(one);
        }
    }

    fn close_shift(&mut self, event: &ShopEvent, counted_u: i64, counted_l: i64) {
        let expected = self.drawer.expected();
        self.shifts.push(Shift {
            at: event.at,
            by: event.by,
            expected_u: expected.u,
            expected_l: expected.l,
            counted_u,
            counted_l,
            taken_u: self.drawer.taken_u,
            taken_l: self.drawer.taken_l,
        });
        self.drawer = Drawer::opened(counted_u, counted_l);
    }
}
