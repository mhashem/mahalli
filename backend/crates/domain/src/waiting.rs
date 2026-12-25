//! Events that must wait, because their time is too far ahead, and what has to wait with them: an event that names a
//! sale, customer or item of one that waits would find nothing and change nothing, for good.
//! The till has the same rule in `web/src/domain/waiting.ts`.

use std::collections::HashSet;

use uuid::Uuid;

use crate::event::{Body, ShopEvent};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
enum Thing<'a> {
    Event(Uuid),
    Sale(&'a str),
    Customer(&'a str),
    Item(&'a str),
}

#[derive(Debug, Default)]
pub struct Waiting<'a>(HashSet<Thing<'a>>);

impl<'a> Waiting<'a> {
    pub fn add(&mut self, event: &'a ShopEvent) {
        self.0.insert(Thing::Event(event.id));
        self.0.extend(match &event.body {
            Body::Sold(sold) => Some(Thing::Sale(&sold.sale_id)),
            Body::CustomerSaved { customer_id, .. } => Some(Thing::Customer(customer_id)),
            Body::ItemSaved { item } => Some(Thing::Item(&item.id)),
            _ => None,
        });
    }

    /// Whether an event belongs to one that waits.
    #[must_use]
    pub fn holds(&self, event: &ShopEvent) -> bool {
        !self.0.is_empty() && self.names_any(&event.body)
    }

    fn names_any(&self, body: &Body) -> bool {
        let one = match body {
            Body::Sold(sold) => {
                let mut items = sold.lines.iter().map(|line| Thing::Item(&line.item_id));
                let customer = sold.customer_id.as_deref().map(Thing::Customer);
                return items.any(|x| self.0.contains(&x)) || customer.is_some_and(|x| self.0.contains(&x));
            }
            Body::Undone { event_id } => Thing::Event(*event_id),
            Body::Refunded { sale_id } => Thing::Sale(sale_id),
            Body::DebtPaid { customer_id, .. }
            | Body::DebtBefore { customer_id, .. }
            | Body::CustomerSaved { customer_id, .. } => Thing::Customer(customer_id),
            Body::ItemSaved { item } => Thing::Item(&item.id),
            Body::ItemRemoved { item_id }
            | Body::StockCounted { item_id, .. }
            | Body::StockReceived { item_id, .. } => Thing::Item(item_id),
            _ => return false,
        };
        self.0.contains(&one)
    }
}
