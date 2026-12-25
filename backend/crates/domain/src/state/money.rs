//! Money that moves without a sale: debts, expenses, suppliers, and what the owner takes out of the drawer.
use super::{Expense, State, Supplier, Taken};
use crate::event::{Body, Notes};
use crate::money::Cash;

impl State {
    pub(super) fn move_money(&mut self, body: &Body, at: i64) {
        match body {
            Body::DebtPaid {
                customer_id,
                amount,
                notes,
            } => {
                let (cash, rate) = self.moved(*amount, notes.as_ref());
                self.move_debt(customer_id, "دفعة".to_owned(), -amount, at, rate);
                self.drawer.debts_u += cash.u;
                self.drawer.debts_l += cash.l;
            }
            Body::DebtBefore {
                customer_id,
                amount,
                rate,
                ..
            } => self.move_debt(customer_id, "من قبل".to_owned(), *amount, at, *rate),
            Body::Spent { kind, amount, notes } => {
                let rate = self.pay_out(*amount, notes.as_ref());
                self.spent.push(Expense {
                    kind: kind.clone(),
                    amount: *amount,
                    at,
                    rate,
                });
            }
            Body::SupplierBilled { name, amount, .. } => self.owe(name, *amount),
            Body::SupplierPaid { name, amount, notes } => {
                self.owe(name, -amount);
                self.pay_out(*amount, notes.as_ref());
            }
            Body::CashTaken {
                took_u,
                took_l,
                note,
                rate,
            } => {
                self.taken.push(Taken {
                    u: *took_u,
                    l: *took_l,
                    note: note.clone(),
                    at,
                    rate: *rate,
                });
                self.drawer.taken_u += took_u;
                self.drawer.taken_l += took_l;
            }
            _ => {}
        }
    }

    /// The notes of an amount and their rate. An event without them is from when it was all dollars.
    fn moved(&self, amount: i64, notes: Option<&Notes>) -> (Cash, i64) {
        notes.map_or((Cash { u: amount, l: 0 }, self.rate), |n| (n.moved(), n.rate))
    }

    fn pay_out(&mut self, amount: i64, notes: Option<&Notes>) -> i64 {
        let (cash, rate) = self.moved(amount, notes);
        self.drawer.out_u += cash.u;
        self.drawer.out_l += cash.l;
        rate
    }

    fn owe(&mut self, name: &str, amount: i64) {
        let new = || Supplier {
            name: name.to_owned(),
            owed: 0,
        };
        self.suppliers.entry(name.to_owned()).or_insert_with(new).owed += amount;
    }
}
