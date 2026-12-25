//! Money that moves without a sale: debts, expenses, suppliers, and what the owner takes out of the drawer.
use super::{Expense, Move, State, Supplier, Taken};
use crate::event::{Body, Notes};

/// What a payment does to what is owed.
fn paid(amount: i64, at: i64, notes: Notes) -> Move {
    Move {
        text: "دفعة".to_owned(),
        amount: -amount,
        at,
        rate: notes.rate,
        notes: Some(notes),
    }
}

/// What makes the debt bigger.
fn owed(text: &str, amount: i64, at: i64, rate: i64) -> Move {
    Move {
        text: text.to_owned(),
        amount,
        at,
        rate,
        notes: None,
    }
}

impl State {
    pub(super) fn move_money(&mut self, body: &Body, at: i64) {
        match body {
            Body::DebtPaid {
                customer_id,
                amount,
                notes,
            } => {
                let notes = self.notes(*amount, *notes);
                self.move_debt(customer_id, paid(*amount, at, notes));
                let cash = notes.moved();
                self.drawer.debts_u += cash.u;
                self.drawer.debts_l += cash.l;
            }
            Body::DebtBefore {
                customer_id,
                amount,
                rate,
                ..
            } => self.move_debt(customer_id, owed("من قبل", *amount, at, *rate)),
            Body::Spent { kind, amount, notes } => {
                let notes = self.notes(*amount, *notes);
                self.pay_out(notes);
                self.spent.push(Expense {
                    kind: kind.clone(),
                    amount: *amount,
                    at,
                    rate: notes.rate,
                });
            }
            Body::SupplierBilled { name, amount, rate } => {
                self.owe(name, owed("فاتورة", *amount, at, rate.unwrap_or(self.rate)));
            }
            Body::SupplierPaid { name, amount, notes } => {
                let notes = self.notes(*amount, *notes);
                self.owe(name, paid(*amount, at, notes));
                self.pay_out(notes);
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
    fn notes(&self, amount: i64, notes: Option<Notes>) -> Notes {
        notes.unwrap_or_else(|| Notes::dollars(amount, self.rate))
    }

    fn pay_out(&mut self, notes: Notes) {
        let cash = notes.moved();
        self.drawer.out_u += cash.u;
        self.drawer.out_l += cash.l;
    }

    fn owe(&mut self, name: &str, one: Move) {
        let new = || Supplier {
            name: name.to_owned(),
            owed: 0,
            moves: Vec::new(),
        };
        let supplier = self.suppliers.entry(name.to_owned()).or_insert_with(new);
        supplier.owed += one.amount;
        supplier.moves.push(one);
    }
}
