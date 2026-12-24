#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

use mahalli_domain::event::ShopEvent;
use mahalli_domain::state::fold;
use serde_json::json;
use std::time::{Duration, Instant};
use uuid::Uuid;

/// A year of a busy shop: sales for cash and on credit, some refunded, some taken back.
fn year(count: u128) -> Vec<ShopEvent> {
    let id = |n: u128| Uuid::from_u128(n);
    let opening = [
        json!({"type": "itemSaved", "item": {"id": "i", "name": "i", "cat": "food", "price": 75, "cost": 60, "min": 5, "barcode": ""}}),
        json!({"type": "stockCounted", "itemId": "i", "qty": 1000}),
        json!({"type": "customerSaved", "customerId": "c", "name": "c"}),
    ];
    let line = json!({"itemId": "i", "name": "i", "qty": 1, "price": 75, "cost": 60});
    let body = |n: u128| match n % 10 {
        8 => json!({"type": "refunded", "saleId": format!("s{}", n - 2)}),
        9 => json!({"type": "undone", "eventId": id(n - 2)}),
        k => json!({
            "type": "sold", "saleId": format!("s{n}"), "no": 1001 + n, "lines": [line, line, line],
            "discount": 0, "total": 225, "rate": 89500, "pay": if k == 0 { "debt" } else { "usd" },
            "customerId": "c", "paidU": if k == 0 { 0 } else { 225 }, "paidL": 0, "backU": 0, "backL": 0,
        }),
    };
    (0..count)
        .map(|n| {
            let mut e = opening
                .get(usize::try_from(n).unwrap())
                .cloned()
                .unwrap_or_else(|| body(n));
            e["id"] = json!(id(n));
            e["by"] = json!(id(0));
            e["at"] = json!(1_767_225_600_000_i64);
            serde_json::from_value(e).unwrap()
        })
        .collect()
}

#[test]
fn a_hundred_thousand_events_add_up_quickly() {
    let events = year(100_000);
    let start = Instant::now();
    let state = fold(&events);
    let took = start.elapsed();
    println!("fold of {} events: {took:?}", events.len());
    // 8 of every 10 are sales and one of those is taken back; the opening stands in place of the first 3
    assert_eq!(state.sales.len(), 100_000 / 10 * 7 - 3);
    let limit = if cfg!(debug_assertions) { 1000 } else { 200 };
    assert!(took < Duration::from_millis(limit), "{took:?}");
}
