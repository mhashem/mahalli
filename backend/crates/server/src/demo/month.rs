//! A month in a branch: deliveries, sales, debts, expenses and a closing each evening, as events of its till.
use mahalli_domain::event::{Body, ItemInfo, Line, Pay, ShopEvent, Sold};
use mahalli_domain::money::{Cash, change, round_div, to_lira};
use mahalli_domain::state::{Drawer, State};
use time::OffsetDateTime;
use uuid::Uuid;

use super::dice::Dice;

const MINUTE: i64 = 60_000;
const DAY: i64 = 24 * 60 * MINUTE;
/// Days that are over; today comes on top.
const DAYS: i64 = 30;
/// Near enough to the clock of Beirut: in summer the shop opens an hour later.
const BEIRUT: i64 = 2 * 60 * MINUTE;
const OPENS: i64 = 7 * 60 * MINUTE;
const CLOSES: i64 = 21 * 60 * MINUTE;
/// The last mornings without a delivery, so that something runs low.
const NOTHING_CAME: i64 = 2;
/// How many days ago the drawer was short.
const SHORT_DRAWER: i64 = 3;

const CUSTOMERS: [&str; 5] = ["أبو حسن", "إم جورج", "سمير النجّار", "ليلى", "الأستاذ فادي"];
/// Owes from the first days and never pays.
const NEVER_PAYS: usize = 2;
const EXPENSES: [(&str, i64); 5] = [
    ("اشتراك المولّد", 9_000),
    ("كهربا", 3_500),
    ("أكياس", 1_200),
    ("تصليح البراد", 4_000),
    ("تنضيف", 1_500),
];

const SUPPLIER: &str = "موزّع الضيعة";
/// Cents that stay in the drawer overnight.
const FOR_CHANGE: i64 = 10_000;

pub struct Month {
    now: i64,
    /// Midnight in Beirut of today.
    today: i64,
    rate: i64,
}

pub struct Branch {
    pub seed: u64,
    /// On an ordinary day.
    pub sales: i64,
    /// The first is there most of the time.
    pub sellers: [Uuid; 2],
}

impl Month {
    pub fn new(now: OffsetDateTime, rate: i64) -> Self {
        let now = now.unix_timestamp() * 1000;
        let today = (now + BEIRUT).div_euclid(DAY) * DAY - BEIRUT;
        Self { now, today, rate }
    }

    /// The list of goods, before the first day.
    pub fn goods(&self, items: &[ItemInfo], by: Uuid) -> Vec<ShopEvent> {
        let at = self.today - DAYS * DAY;
        let saved = items.iter().map(|item| Body::ItemSaved { item: item.clone() });
        saved.map(|body| event(at, by, body)).collect()
    }

    pub fn of(&self, branch: &Branch, items: &[ItemInfo]) -> Vec<ShopEvent> {
        let mut till = Till::new(branch, items, self.rate, self.now);
        till.prepare(self.today - DAYS * DAY + OPENS - 30 * MINUTE);
        for ago in (0..=DAYS).rev() {
            till.live(self.today - ago * DAY, ago);
        }
        till.done
    }
}

fn event(at: i64, by: Uuid, body: Body) -> ShopEvent {
    ShopEvent {
        id: Uuid::new_v4(),
        at,
        by,
        body,
    }
}

/// Adds up its own events the way a real till does, to know what is on the shelf and in the drawer.
struct Till<'a> {
    branch: &'a Branch,
    items: &'a [ItemInfo],
    rate: i64,
    dice: Dice,
    state: State,
    done: Vec<ShopEvent>,
    no: i64,
    /// Nothing happens after this moment.
    now: i64,
}

impl<'a> Till<'a> {
    fn new(branch: &'a Branch, items: &'a [ItemInfo], rate: i64, now: i64) -> Self {
        let mut state = State::default();
        // What the server and the first till wrote already.
        let opened = Body::BranchOpened {
            name: String::new(),
            rate,
            open_u: FOR_CHANGE,
            open_l: 3_000_000,
        };
        state.apply(&event(0, Uuid::nil(), opened));
        for item in items {
            state.apply(&event(0, Uuid::nil(), Body::ItemSaved { item: item.clone() }));
        }
        let dice = Dice::new(branch.seed);
        Self {
            branch,
            items,
            rate,
            dice,
            state,
            done: Vec::new(),
            no: 0,
            now,
        }
    }

    fn add(&mut self, at: i64, by: Uuid, body: Body) {
        let event = event(at, by, body);
        self.state.apply(&event);
        self.done.push(event);
    }

    /// Counts the shelves and writes the customers down.
    fn prepare(&mut self, at: i64) {
        let by = self.branch.sellers[1];
        for item in self.items {
            let body = Body::StockCounted {
                item_id: item.id.clone(),
                qty: item.min * 5,
            };
            self.add(at, by, body);
        }
        for (n, name) in CUSTOMERS.iter().enumerate() {
            let body = Body::CustomerSaved {
                customer_id: customer(n),
                name: (*name).into(),
            };
            self.add(at, by, body);
        }
    }

    fn live(&mut self, midnight: i64, ago: i64) {
        let opens = midnight + OPENS;
        if opens >= self.now {
            return;
        }
        if ago > NOTHING_CAME {
            self.take_deliveries(opens);
        }
        for at in self
            .moments(midnight)
            .into_iter()
            .filter(|at| *at < self.now)
            .collect::<Vec<_>>()
        {
            self.sell(at, ago);
        }
        let closes = midnight + CLOSES;
        if closes < self.now {
            self.end_day(closes, ago);
        }
    }

    /// When customers come, in order. More of them come before the weekend, and most in the late afternoon.
    fn moments(&mut self, midnight: i64) -> Vec<i64> {
        let weekday = (midnight + BEIRUT).div_euclid(DAY).rem_euclid(7); // 0 is a Thursday
        let busier = if matches!(weekday, 1 | 2) { 130 } else { 100 };
        let count = self.branch.sales * busier / 100 + self.dice.between(-6, 6);
        let mut moments: Vec<i64> = (0..count)
            .map(|_| {
                let from = if self.dice.chance(45) {
                    16 * 60 * MINUTE
                } else {
                    OPENS
                };
                midnight + self.dice.between(from + MINUTE, CLOSES - 10 * MINUTE)
            })
            .collect();
        moments.sort_unstable();
        moments
    }

    fn stock(&self, item: &ItemInfo) -> i64 {
        self.state
            .items
            .get(&item.id)
            .and_then(|i| i.stock)
            .unwrap_or_default()
    }

    /// Fills up what would not last the day, on credit.
    fn take_deliveries(&mut self, at: i64) {
        let by = self.branch.sellers[1];
        let mut bill = 0;
        for item in self.items {
            if self.stock(item) <= item.min * 3 {
                let qty = item.min * 4;
                self.add(
                    at,
                    by,
                    Body::StockReceived {
                        item_id: item.id.clone(),
                        qty,
                    },
                );
                bill += qty * item.cost;
            }
        }
        if bill > 0 {
            self.add(
                at,
                by,
                Body::SupplierBilled {
                    name: SUPPLIER.into(),
                    amount: bill,
                },
            );
        }
    }

    /// Pays the supplier from what the drawer has over its change.
    fn pay_supplier(&mut self, at: i64, by: Uuid) {
        let owed = self.state.suppliers.get(SUPPLIER).map_or(0, |s| s.owed);
        let amount = owed.min(self.dollars() - FOR_CHANGE) / 500 * 500;
        if amount > 0 {
            self.add(
                at,
                by,
                Body::SupplierPaid {
                    name: SUPPLIER.into(),
                    amount,
                },
            );
        }
    }

    /// Cents that should be in the drawer.
    fn dollars(&self) -> i64 {
        let Drawer {
            open_u,
            sales_u,
            debts,
            out,
            ..
        } = self.state.drawer;
        open_u + sales_u + debts - out
    }

    fn sell(&mut self, at: i64, ago: i64) {
        let lines = self.basket();
        if lines.is_empty() {
            return;
        }
        let seller = self.branch.sellers[usize::from(self.dice.chance(20))];
        let discount = if self.dice.chance(4) { 5 } else { 0 };
        let full: i64 = lines.iter().map(|l| l.qty * l.price).sum();
        let total = round_div(full * (100 - discount), 100);
        let (pay, debtor) = self.way_to_pay(ago);
        let paid = self.hands_over(pay, total);
        let back = if debtor.is_none() && pay != Pay::Card {
            change(total, paid, self.rate)
        } else {
            Cash { u: 0, l: 0 }
        };
        self.no += 1;
        let sale_id = Uuid::new_v4().to_string();
        let sold = Sold {
            sale_id: sale_id.clone(),
            no: self.no,
            lines,
            discount,
            total,
            rate: self.rate,
            pay,
            customer_id: debtor.map(customer),
            paid_u: paid.u,
            paid_l: paid.l,
            back_u: back.u,
            back_l: back.l,
        };
        self.add(at, seller, Body::Sold(sold));
        let later = at + 5 * MINUTE;
        if self.dice.chance(1) && pay != Pay::Debt && later < self.now {
            self.add(later, seller, Body::Refunded { sale_id });
        }
    }

    /// One to five different things that are on the shelf, the first of the list more often.
    fn basket(&mut self) -> Vec<Line> {
        let mut lines: Vec<Line> = Vec::new();
        for _ in 0..self.dice.between(1, 5) {
            let most = self.dice.roll(self.items.len()) + 1;
            let item = &self.items[self.dice.roll(most)];
            let qty = if item.price < 200 {
                self.dice.between(1, 3)
            } else {
                1
            };
            if self.stock(item) < qty || lines.iter().any(|l| l.item_id == item.id) {
                continue;
            }
            lines.push(Line {
                item_id: item.id.clone(),
                name: item.name.clone(),
                qty,
                price: item.price,
                cost: item.cost,
            });
        }
        lines
    }

    fn way_to_pay(&mut self, ago: i64) -> (Pay, Option<usize>) {
        match self.dice.roll(100) {
            0..50 => (Pay::Usd, None),
            50..82 => (Pay::Lbp, None),
            82..94 => (Pay::Card, None),
            _ if ago > DAYS - 4 => (Pay::Debt, Some(NEVER_PAYS)),
            _ => {
                let others = [0, 1, 3, 4];
                (Pay::Debt, Some(others[self.dice.roll(others.len())]))
            }
        }
    }

    /// The notes that a customer gives: the next whole 5 dollars, or the next 100,000 lira.
    fn hands_over(&self, pay: Pay, total: i64) -> Cash {
        let up_to = |amount: i64, note: i64| (amount + note - 1) / note * note;
        match pay {
            Pay::Usd => Cash {
                u: up_to(total, 500),
                l: 0,
            },
            Pay::Lbp => Cash {
                u: 0,
                l: up_to(to_lira(total, self.rate), 100_000),
            },
            Pay::Card | Pay::Debt => Cash { u: 0, l: 0 },
        }
    }

    /// Debts come in, bills go out, and the drawer is counted.
    fn end_day(&mut self, at: i64, ago: i64) {
        let by = self.branch.sellers[1];
        if self.dice.chance(35) {
            self.take_a_debt(at - 8 * MINUTE, by);
        }
        if self.dice.chance(30) {
            let (kind, amount) = EXPENSES[self.dice.roll(EXPENSES.len())];
            self.add(
                at - 5 * MINUTE,
                by,
                Body::Spent {
                    kind: kind.into(),
                    amount,
                },
            );
        }
        self.pay_supplier(at - 2 * MINUTE, by);
        let short = if ago == SHORT_DRAWER { 700 } else { 0 };
        let counted_u = (self.dollars() - short).max(0);
        let counted_l = (self.state.drawer.open_l + self.state.drawer.sales_l).max(0);
        self.add(at, by, Body::ShiftClosed { counted_u, counted_l });
    }

    fn take_a_debt(&mut self, at: i64, by: Uuid) {
        let id = customer([0, 1, 3, 4][self.dice.roll(4)]);
        let owes = self.state.customers.get(&id).map_or(0, |c| c.balance);
        if owes > 0 {
            let amount = if owes > 2_000 { owes / 2 } else { owes };
            self.add(
                at,
                by,
                Body::DebtPaid {
                    customer_id: id,
                    amount,
                },
            );
        }
    }
}

fn customer(n: usize) -> String {
    format!("demo-customer-{}", n + 1)
}
