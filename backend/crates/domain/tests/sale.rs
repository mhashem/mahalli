//! What reports need to know about one sale, and taking one out of the sum.
#![allow(clippy::unwrap_used)]

use mahalli_domain::event::{ShopEvent, Sold};
use mahalli_domain::state::fold;
use serde_json::{Value, json};
use uuid::Uuid;

fn sold(lines: &[(i64, i64)], discount: i64) -> Sold {
    let full: i64 = lines.iter().map(|(qty, price)| qty * price).sum();
    let lines: Vec<Value> = lines
        .iter()
        .map(|(qty, price)| json!({"itemId": "i", "name": "i", "qty": qty, "price": price, "cost": 1}))
        .collect();
    serde_json::from_value(json!({
        "saleId": "s", "no": 1, "lines": lines, "discount": discount, "rate": 89500,
        "total": (full * (100 - discount) + 50) / 100, "pay": "card", "customerId": null,
        "paidU": 0, "paidL": 0, "backU": 0, "backL": 0,
    }))
    .unwrap()
}

#[test]
fn what_each_line_brought_adds_up_to_the_total() {
    assert_eq!(sold(&[(2, 75), (1, 190)], 0).line_totals(), [150, 190]);
    // 33% off three times 1 cent leaves 2 cents for three lines
    assert_eq!(
        sold(&[(1, 1), (1, 1), (1, 1)], 33)
            .line_totals()
            .iter()
            .sum::<i64>(),
        2
    );
    for discount in 0..=100 {
        let sale = sold(&[(1, 5), (3, 333), (7, 1), (1, 0), (2, 1999)], discount);
        let parts = sale.line_totals();
        assert_eq!(parts.iter().sum::<i64>(), sale.total, "{discount}%");
        assert!(parts.iter().all(|cents| *cents >= 0), "{discount}%: {parts:?}");
    }
}

#[test]
fn a_sale_taken_out_leaves_what_there_was_without_it() {
    let event = |n: u128, body: Value| -> ShopEvent {
        let mut body = body;
        body["id"] = json!(Uuid::from_u128(n));
        body["by"] = json!(Uuid::nil());
        body["at"] = json!(n);
        serde_json::from_value(body).unwrap()
    };
    let sale = |id: &str, pay: &str| {
        let paid = if pay == "usd" { 300 } else { 0 };
        json!({"type": "sold", "saleId": id, "no": 1001, "lines": [{"itemId": "i", "name": "i", "qty": 3, "price": 100, "cost": 1}],
               "discount": 0, "total": 300, "rate": 89500, "pay": pay, "customerId": "c", "paidU": paid, "paidL": 0, "backU": 0, "backL": 0})
    };
    let list = [
        event(
            1,
            json!({"type": "itemSaved", "item": {"id": "i", "name": "i", "cat": "food", "price": 100, "cost": 1, "min": 0, "barcode": ""}}),
        ),
        event(2, json!({"type": "stockCounted", "itemId": "i", "qty": 10})),
        event(
            3,
            json!({"type": "customerSaved", "customerId": "c", "name": "c"}),
        ),
        event(4, sale("cash", "usd")),
        event(5, sale("credit", "debt")),
    ];
    let mut state = fold(&list);
    state.unsell("credit");
    state.unsell("cash");
    state.unsell("never sold");
    let before = fold(&list[..3]);
    assert_eq!(
        (&state.items, &state.sales, &state.drawer),
        (&before.items, &before.sales, &before.drawer)
    );
    assert_eq!(state.customers["c"].balance, 0);
}
