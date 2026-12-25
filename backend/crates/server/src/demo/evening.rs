//! The end of a day in the demo: debts come in, bills go out in the notes that the drawer has, and it is counted.
use mahalli_domain::event::{Body, Notes};
use mahalli_domain::money::{Cash, pay_off, to_lira, worth};
use uuid::Uuid;

use super::month::{FOR_CHANGE, MINUTE, SUPPLIER, Till, customer};

/// How many days ago the drawer was short.
const SHORT_DRAWER: i64 = 3;
/// How often the owner takes home what the drawer has over its change, and the supplier waits.
const TAKEN_EVERY: i64 = 7;
/// The notes that bills are paid with.
const DOLLARS: i64 = 500;
const LIRA: i64 = 100_000;

const EXPENSES: [(&str, i64); 5] = [
    ("اشتراك المولّد", 9_000),
    ("كهربا", 3_500),
    ("أكياس", 1_200),
    ("تصليح البراد", 4_000),
    ("تنضيف", 1_500),
];

impl Till<'_> {
    pub(super) fn end_day(&mut self, at: i64, ago: i64) {
        let by = self.branch.sellers[1];
        if self.dice.chance(35) {
            self.take_a_debt(at - 8 * MINUTE, by);
        }
        if self.dice.chance(30) {
            self.pay_an_expense(at - 5 * MINUTE, by);
        }
        if ago % TAKEN_EVERY == 0 {
            self.take_home(at - 2 * MINUTE, by);
        } else {
            self.pay_supplier(at - 2 * MINUTE, by);
        }
        let short = if ago == SHORT_DRAWER { 700 } else { 0 };
        let there = self.state.drawer.expected();
        let counted = Body::ShiftClosed {
            counted_u: (there.u - short).max(0),
            counted_l: there.l.max(0),
        };
        self.add(at, by, counted);
    }

    /// Half of them bring lira, to the thousand.
    fn take_a_debt(&mut self, at: i64, by: Uuid) {
        let customer_id = customer([0, 1, 3, 4][self.dice.roll(4)]);
        let owes = self.state.customers.get(&customer_id).map_or(0, |c| c.balance);
        if owes <= 0 {
            return;
        }
        let wanted = if owes > 2_000 { owes / 2 } else { owes };
        let paid = if self.dice.chance(50) {
            Cash {
                u: 0,
                l: to_lira(wanted, self.rate),
            }
        } else {
            Cash { u: wanted, l: 0 }
        };
        let (amount, notes) = self.settle(owes, paid);
        let body = Body::DebtPaid {
            customer_id,
            amount,
            notes,
        };
        self.add(at, by, body);
    }

    /// In lira when there are enough of them.
    fn pay_an_expense(&mut self, at: i64, by: Uuid) {
        let (kind, due) = EXPENSES[self.dice.roll(EXPENSES.len())];
        let lira = to_lira(due, self.rate);
        let paid = if self.spare().l >= lira {
            Cash { u: 0, l: lira }
        } else {
            Cash { u: due, l: 0 }
        };
        let (amount, notes) = self.settle(due, paid);
        let body = Body::Spent {
            kind: kind.into(),
            amount,
            notes,
        };
        self.add(at, by, body);
    }

    /// Lira first: they are what a shop wants to be rid of.
    fn pay_supplier(&mut self, at: i64, by: Uuid) {
        let owed = self.state.suppliers.get(SUPPLIER).map_or(0, |s| s.owed);
        if owed <= 0 {
            return;
        }
        let spare = self.spare();
        let l = spare.l.min(owed * self.rate / 100) / LIRA * LIRA;
        let left = owed - worth(Cash { u: 0, l }, self.rate);
        let u = spare.u.min(left) / DOLLARS * DOLLARS;
        let (amount, notes) = self.settle(owed, Cash { u, l });
        if amount > 0 {
            let body = Body::SupplierPaid {
                name: SUPPLIER.into(),
                amount,
                notes,
            };
            self.add(at, by, body);
        }
    }

    fn take_home(&mut self, at: i64, by: Uuid) {
        let Cash { u, l } = self.spare();
        if u < DOLLARS && l < LIRA {
            return;
        }
        let body = Body::CashTaken {
            took_u: u / DOLLARS * DOLLARS,
            took_l: l / LIRA * LIRA,
            note: "لصاحب المحل".into(),
            rate: self.rate,
        };
        self.add(at, by, body);
    }

    /// What the drawer has over its change.
    fn spare(&self) -> Cash {
        let there = self.state.drawer.expected();
        Cash {
            u: (there.u - FOR_CHANGE.u).max(0),
            l: (there.l - FOR_CHANGE.l).max(0),
        }
    }

    fn settle(&self, due: i64, paid: Cash) -> (i64, Option<Notes>) {
        let (amount, back) = pay_off(due, paid, self.rate);
        let notes = Notes {
            paid_u: paid.u,
            paid_l: paid.l,
            back_u: back.u,
            back_l: back.l,
            rate: self.rate,
        };
        (amount, Some(notes))
    }
}
