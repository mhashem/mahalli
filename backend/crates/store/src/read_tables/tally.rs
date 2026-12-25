use std::collections::HashMap;

use mahalli_domain::event::{Body, ShopEvent};
use mahalli_domain::state::{Expense, Move, Shift, State, Taken};
use uuid::Uuid;

/// The state, all of it or the part that some events touch, with the numbers its rows need.
#[derive(Default)]
pub struct Tally {
    pub state: State,
    /// The event that put each one in the list, by key.
    pub items: HashMap<String, i64>,
    pub customers: HashMap<String, i64>,
    pub suppliers: HashMap<String, i64>,
    pub sales: HashMap<String, i64>,
    /// Rows that the events added here left, each with its `seq`. They are moved out of `state`.
    pub moves: Vec<(i64, String, Move)>,
    pub spent: Vec<(i64, Uuid, Expense)>,
    pub taken: Vec<(i64, Uuid, Taken)>,
    pub shifts: Vec<(i64, Shift)>,
}

impl Tally {
    /// Adds the next event of the list. Of one that is taken back only the invoice number stays used.
    pub fn add(&mut self, seq: i64, event: &ShopEvent, undone: bool) {
        if undone {
            return self.state.keep_number(event);
        }
        self.place(seq, &event.body);
        let debtor = self.debtor(&event.body);
        self.state.apply(event);
        self.take_rows(seq, event.by, debtor);
    }

    /// Takes off a sale that nothing was built on. One that never counted, because its `saleId` was used before,
    /// changes nothing.
    pub fn take_out(&mut self, event: &ShopEvent) {
        let Body::Sold(sold) = &event.body else { return };
        let counted = self.state.sales.get(&sold.sale_id);
        if counted.is_none_or(|sale| sale.id != event.id) {
            return;
        }
        self.state.unsell(&sold.sale_id);
        for customer in self.state.customers.values_mut() {
            customer.moves.clear(); // its row goes by its number
        }
    }

    /// Drops the names in the lines of a sale, which are most of its size.
    pub fn forget_names(&mut self, sale_id: &str) {
        if let Some(sale) = self.state.sales.get_mut(sale_id) {
            for line in &mut sale.sold.lines {
                line.name = String::new();
            }
        }
    }

    fn place(&mut self, seq: i64, body: &Body) {
        let state = &self.state;
        let (places, key, there) = match body {
            Body::ItemSaved { item } => (&mut self.items, &item.id, state.items.get(&item.id).is_some()),
            Body::CustomerSaved { customer_id: id, .. } => {
                (&mut self.customers, id, state.customers.contains_key(id))
            }
            Body::SupplierBilled { name, .. } | Body::SupplierPaid { name, .. } => {
                (&mut self.suppliers, name, state.suppliers.contains_key(name))
            }
            Body::Sold(sold) => (
                &mut self.sales,
                &sold.sale_id,
                state.sales.contains_key(&sold.sale_id),
            ),
            _ => return,
        };
        if !there {
            places.insert(key.clone(), seq);
        }
    }

    /// Whose debt an event can change.
    fn debtor(&self, body: &Body) -> Option<String> {
        match body {
            Body::Sold(sold) => sold.customer_id.clone(),
            Body::Refunded { sale_id } => self.state.sales.get(sale_id)?.sold.customer_id.clone(),
            Body::DebtPaid { customer_id, .. } | Body::DebtBefore { customer_id, .. } => {
                Some(customer_id.clone())
            }
            _ => None,
        }
    }

    fn take_rows(&mut self, seq: i64, by: Uuid, debtor: Option<String>) {
        let state = &mut self.state;
        if let Some((id, customer)) = debtor.and_then(|id| state.customers.get_mut(&id).map(|c| (id, c))) {
            let moves = customer.moves.drain(..);
            self.moves.extend(moves.map(|m| (seq, id.clone(), m)));
        }
        self.spent.extend(state.spent.drain(..).map(|x| (seq, by, x)));
        self.taken.extend(state.taken.drain(..).map(|x| (seq, by, x)));
        self.shifts.extend(state.shifts.drain(..).map(|x| (seq, x)));
    }
}
