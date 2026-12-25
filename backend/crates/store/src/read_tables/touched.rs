use std::collections::HashSet;

use mahalli_domain::event::{Body, Sold};

/// The keys of what some events have to do with. The drawer and the settings are one row, and always read.
#[derive(Default)]
pub struct Touched {
    pub items: HashSet<String>,
    pub customers: HashSet<String>,
    pub sales: HashSet<String>,
    pub suppliers: HashSet<String>,
}

impl Touched {
    pub fn add(&mut self, body: &Body) {
        match body {
            Body::ItemSaved { item } => insert(&mut self.items, &item.id),
            Body::ItemRemoved { item_id }
            | Body::StockCounted { item_id, .. }
            | Body::StockReceived { item_id, .. } => insert(&mut self.items, item_id),
            Body::CustomerSaved { customer_id, .. }
            | Body::DebtPaid { customer_id, .. }
            | Body::DebtBefore { customer_id, .. } => insert(&mut self.customers, customer_id),
            Body::Sold(sold) => self.add_sale(sold),
            // what is in the sale is added once it is read
            Body::Refunded { sale_id } => insert(&mut self.sales, sale_id),
            Body::SupplierBilled { name, .. } | Body::SupplierPaid { name, .. } => {
                insert(&mut self.suppliers, name);
            }
            Body::BranchOpened { .. }
            | Body::RateSet { .. }
            | Body::OptionsSet { .. }
            | Body::Spent { .. }
            | Body::CashTaken { .. }
            | Body::ShiftClosed { .. }
            | Body::Undone { .. } => {}
        }
    }

    pub fn add_sale(&mut self, sold: &Sold) {
        insert(&mut self.sales, &sold.sale_id);
        for line in &sold.lines {
            insert(&mut self.items, &line.item_id);
        }
        if let Some(customer_id) = &sold.customer_id {
            insert(&mut self.customers, customer_id);
        }
    }
}

fn insert(keys: &mut HashSet<String>, key: &str) {
    if !keys.contains(key) {
        keys.insert(key.to_owned());
    }
}
