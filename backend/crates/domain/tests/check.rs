//! What the server refuses to take from a till, and what it must not refuse.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

use mahalli_domain::check::{self, Rejection, read, read_text};
use mahalli_domain::money::{Cash, pay_off, to_lira};
use serde_json::{Value, json};

const NOW: i64 = 1_767_225_600_000;
const DAY: i64 = 86_400_000;

fn event(mut body: Value) -> Value {
    body["id"] = json!("00000000-0000-4000-8000-000000000001");
    body["by"] = json!("00000000-0000-4000-8000-000000000002");
    body["at"] = json!(NOW);
    body
}

/// Two breads and a milk less 5%: 323 cents, paid with 20 dollars.
fn sale() -> Value {
    event(json!({
        "type": "sold", "saleId": "s1", "no": 1001, "discount": 5, "total": 323, "rate": 89500,
        "lines": [
            {"itemId": "bread", "name": "خبز", "qty": 2, "price": 75, "cost": 60},
            {"itemId": "milk", "name": "لبنة", "qty": 1, "price": 190, "cost": 155},
        ],
        "pay": "usd", "customerId": null, "paidU": 2000, "paidL": 0, "backU": 1600, "backL": 69000,
    }))
}

fn with(mut event: Value, changes: Value) -> Value {
    for (key, value) in changes.as_object().unwrap() {
        event[key] = value.clone();
    }
    event
}

fn refused(event: &Value) -> Rejection {
    read(event, NOW).expect_err(&format!("should be refused: {event}"))
}

fn assert_taken(event: &Value) {
    assert_eq!(read(event, NOW).err(), None, "should be taken: {event}");
}

fn assert_bad_shape(event: &Value) {
    assert!(matches!(refused(event), Rejection::Shape(_)), "{event}");
}

#[test]
fn takes_a_right_sale() {
    assert_taken(&sale());
}

#[test]
fn refuses_an_unknown_type() {
    let Rejection::Shape(why) = refused(&event(json!({"type": "flew"}))) else {
        panic!("not a shape")
    };
    assert!(why.contains("flew"), "{why}");
    // tills know by these words that the server is older than they are, and keep the event (web/src/data/exchange.ts)
    let text = refused(&event(json!({"type": "flew"}))).to_string();
    assert!(text.starts_with("shape: unknown variant `flew`"), "{text}");
}

#[test]
fn refuses_notes_that_are_not_whole_instead_of_forgetting_them() {
    let paid =
        |notes: Value| event(json!({"type": "debtPaid", "customerId": "c", "amount": 100, "notes": notes}));
    assert_taken(&paid(
        json!({"paidU": 100, "paidL": 0, "backU": 0, "backL": 0, "rate": 89500}),
    ));
    assert_bad_shape(&paid(json!({"paidU": 100})));
    assert_bad_shape(&paid(
        json!({"paidU": 100, "paidL": 0.5, "backU": 0, "backL": 0, "rate": 89500}),
    ));
}

#[test]
fn refuses_a_bad_shape() {
    assert_bad_shape(&json!([]));
    assert_bad_shape(&event(json!({"type": "spent", "kind": "كهربا"})));
    assert_bad_shape(&event(json!({"type": "spent", "kind": "كهربا", "amount": 1.5})));
    assert_bad_shape(&with(sale(), json!({"id": "e1"})));
    assert_bad_shape(&with(sale(), json!({"pay": "cheque"})));
}

fn assert_amounts_refused<const N: usize>(cases: [(&'static str, Value); N]) {
    for (field, event) in cases {
        assert_eq!(refused(&event), Rejection::Amount(field), "{event}");
    }
}

#[test]
fn refuses_negative_and_absurd_amounts() {
    let opened = event(json!({"type": "branchOpened", "name": "محل", "rate": 89500, "openU": 0, "openL": 0}));
    assert_amounts_refused([
        ("openU", with(opened.clone(), json!({"openU": -1}))),
        (
            "openL",
            with(opened.clone(), json!({"openL": check::MAX_LIRA + 1})),
        ),
        ("rate", with(opened, json!({"rate": 0}))),
        (
            "rate",
            event(json!({"type": "rateSet", "rate": check::MAX_RATE + 1})),
        ),
        (
            "qty",
            event(json!({"type": "stockCounted", "itemId": "i", "qty": -1})),
        ),
        (
            "qty",
            event(json!({"type": "stockReceived", "itemId": "i", "qty": check::MAX_QTY + 1})),
        ),
        (
            "amount",
            event(json!({"type": "debtPaid", "customerId": "c", "amount": -5})),
        ),
        (
            "amount",
            event(json!({"type": "spent", "kind": "", "amount": check::MAX_CENTS + 1})),
        ),
        (
            "amount",
            event(json!({"type": "supplierBilled", "name": "", "amount": i64::MAX})),
        ),
        (
            "amount",
            event(json!({"type": "supplierPaid", "name": "", "amount": i64::MIN})),
        ),
        (
            "countedU",
            event(json!({"type": "shiftClosed", "countedU": -1, "countedL": 0})),
        ),
        (
            "countedL",
            event(json!({"type": "shiftClosed", "countedU": 0, "countedL": check::MAX_LIRA + 1})),
        ),
    ]);
}

#[test]
fn refuses_negative_and_absurd_amounts_of_an_item() {
    let item = |key: &str, n: i64| {
        let info =
            json!({"id": "i", "name": "", "cat": "food", "price": 1, "cost": 1, "min": 1, "barcode": ""});
        event(json!({"type": "itemSaved", "item": with(info, json!({key: n}))}))
    };
    assert_taken(&item("price", 0));
    assert_amounts_refused([
        ("price", item("price", -1)),
        ("cost", item("cost", check::MAX_CENTS + 1)),
        ("min", item("min", -1)),
    ]);
}

#[test]
fn refuses_negative_and_absurd_amounts_of_a_sale() {
    let line = |key: &str, n: i64| {
        let mut sale = sale();
        sale["lines"][0][key] = json!(n);
        sale
    };
    assert_amounts_refused([
        ("qty", line("qty", 0)),
        ("price", line("price", i64::MAX)),
        ("cost", line("cost", -1)),
        ("no", with(sale(), json!({"no": 9_000_000_000_000_000_i64}))),
        ("discount", with(sale(), json!({"discount": 101}))),
        ("total", with(sale(), json!({"total": -323}))),
        ("rate", with(sale(), json!({"rate": 0}))),
        ("paidU", with(sale(), json!({"paidU": i64::MAX}))),
        ("paidL", with(sale(), json!({"paidL": -1000}))),
        ("backU", with(sale(), json!({"backU": -1}))),
        ("backL", with(sale(), json!({"backL": i64::MAX}))),
    ]);
}

/// 500 lines at every limit, all given away: the largest sum there can be.
#[test]
fn adds_up_the_largest_sale_without_overflow() {
    let line =
        json!({"itemId": "i", "name": "i", "qty": check::MAX_QTY, "price": check::MAX_CENTS, "cost": 0});
    let free = json!({"lines": vec![line; 500], "discount": 100, "total": 0, "rate": check::MAX_RATE,
        "paidU": check::MAX_CENTS, "paidL": 0, "backU": check::MAX_CENTS, "backL": 0});
    assert_taken(&with(sale(), free.clone()));
    assert_eq!(
        refused(&with(sale(), with(free, json!({"discount": 0})))),
        Rejection::Total
    );
}

#[test]
fn refuses_more_than_500_lines_and_none() {
    let of = |n: usize| {
        let line = json!({"itemId": "i", "name": "i", "qty": 1, "price": 1, "cost": 0});
        let n64 = i64::try_from(n).unwrap();
        with(
            sale(),
            json!({"lines": vec![line; n], "discount": 0, "total": n64, "paidU": n64, "backU": 0, "backL": 0}),
        )
    };
    assert_taken(&of(500));
    assert_eq!(refused(&of(501)), Rejection::Lines);
    assert_eq!(refused(&of(0)), Rejection::Lines);
}

#[test]
fn refuses_a_total_that_is_not_the_lines_less_the_discount() {
    assert_eq!(refused(&with(sale(), json!({"total": 324}))), Rejection::Total);
    assert_eq!(refused(&with(sale(), json!({"discount": 6}))), Rejection::Total);
}

#[test]
fn refuses_paid_less_than_due() {
    let short = json!({"paidU": 322, "backU": 0, "backL": 0});
    assert_eq!(refused(&with(sale(), short)), Rejection::Paid);
}

#[test]
fn refuses_cash_on_a_card_or_a_debt() {
    for pay in ["card", "debt"] {
        let sale = with(sale(), json!({"pay": pay, "customerId": "c1"}));
        assert_eq!(refused(&sale), Rejection::Paid);
        assert_taken(&with(sale, json!({"paidU": 0, "backU": 0, "backL": 0})));
    }
}

#[test]
fn refuses_a_debt_that_nobody_owes() {
    let nobody = json!({"pay": "debt", "paidU": 0, "backU": 0, "backL": 0});
    assert_eq!(refused(&with(sale(), nobody)), Rejection::Debtor);
}

#[test]
fn refuses_a_wrong_change() {
    assert_eq!(refused(&with(sale(), json!({"backU": 1700}))), Rejection::Change);
    assert_eq!(refused(&with(sale(), json!({"backL": 68000}))), Rejection::Change);
}

#[test]
fn refuses_text_over_its_limit() {
    let customer =
        |id: &str, name: &str| event(json!({"type": "customerSaved", "customerId": id, "name": name}));
    let (id, name) = ("c".repeat(check::MAX_ID), "ع".repeat(check::MAX_NAME));
    assert_taken(&customer(&id, &name));
    assert_eq!(
        refused(&customer(&id, &format!("{name}ع"))),
        Rejection::Text("name")
    );
    assert_eq!(
        refused(&customer(&format!("{id}c"), &name)),
        Rejection::Text("customerId")
    );
}

/// Each text of an item and of a sale, so that a field left out of the limits shows.
#[test]
fn refuses_too_long_a_text_in_each_field_of_an_item_and_a_sale() {
    let info = json!({"id": "i", "name": "", "cat": "food", "price": 1, "cost": 1, "min": 1, "barcode": ""});
    let item = event(json!({"type": "itemSaved", "item": info}));
    let sale = with(sale(), json!({"customerId": "c1"}));
    for (good, path, field) in [
        (&item, "/item/id", "id"),
        (&item, "/item/name", "name"),
        (&item, "/item/barcode", "barcode"),
        (&sale, "/saleId", "saleId"),
        (&sale, "/customerId", "customerId"),
        (&sale, "/lines/1/itemId", "itemId"),
        (&sale, "/lines/1/name", "name"),
    ] {
        assert_taken(good);
        let mut bad = good.clone();
        *bad.pointer_mut(path).unwrap() = json!("x".repeat(check::MAX_NAME + 1));
        assert_eq!(refused(&bad), Rejection::Text(field), "{path}");
    }
}

#[test]
fn refuses_text_that_the_database_cannot_hold_and_an_empty_id() {
    let spent = event(json!({"type": "spent", "kind": "a\u{0}b", "amount": 1}));
    assert_eq!(refused(&spent), Rejection::Text("kind"));
    let removed = event(json!({"type": "itemRemoved", "itemId": ""}));
    assert_eq!(refused(&removed), Rejection::Text("itemId"));
}

#[test]
fn tells_a_time_too_far_ahead_from_what_can_never_be_right() {
    let early = json!({"at": NOW + DAY + 1});
    assert_taken(&with(sale(), json!({"at": NOW + DAY})));
    assert!(matches!(
        refused(&with(sale(), early.clone())),
        Rejection::Ahead(_)
    ));
    assert_eq!(refused(&with(sale(), json!({"at": -1}))), Rejection::Time);
    let also_wrong = with(with(sale(), early), json!({"total": 1}));
    assert_eq!(
        refused(&also_wrong),
        Rejection::Total,
        "waiting will not make this one right"
    );
}

#[test]
fn half_an_emoji_is_a_bad_shape() {
    let sent = sale().to_string().replace("لبنة", "\\ud83d");
    assert!(matches!(read_text(&sent, NOW), Err(Rejection::Shape(_))));
    assert!(read_text(&sent.replace("\\ud83d", "\\ud83d\\ude00"), NOW).is_ok());
}

#[test]
fn takes_an_old_event_because_a_till_can_be_offline_for_long() {
    assert_taken(&with(sale(), json!({"at": NOW - 400 * DAY})));
}

/// Numbers that look random and are the same ones every time (splitmix64).
struct Dice(u64);

impl Dice {
    fn int(&mut self, from: i64, to: i64) -> i64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
        let many = u64::try_from(to - from + 1).unwrap();
        from + i64::try_from((z ^ (z >> 31)) % many).unwrap()
    }
    /// Small ones as often as large ones.
    fn up_to(&mut self, digits: u32) -> i64 {
        let digits = u32::try_from(self.int(1, i64::from(digits))).unwrap();
        self.int(1, 10_i64.pow(digits))
    }
}

/// The till has the same test in `web/test/payment.test.ts`.
#[test]
fn takes_the_lira_that_the_till_shows_for_the_rest_as_all_of_it() {
    let mut dice = Dice(46);
    for _ in 0..50_000 {
        let rate = if dice.int(0, 1) == 0 {
            dice.int(80_000, 100_000)
        } else {
            dice.up_to(7)
        };
        let due = dice.up_to(7);
        let dollars = dice.int(0, due - 1);
        let paid = Cash {
            u: dollars,
            l: to_lira(due - dollars, rate),
        };
        let about = format!("{paid:?} for {due} at {rate}");
        assert_eq!(pay_off(due, paid, rate), (due, Cash::default()), "{about}");
        let notes = json!({"paidU": paid.u, "paidL": paid.l, "backU": 0, "backL": 0, "rate": rate});
        for body in [
            json!({"type": "debtPaid", "customerId": "c", "amount": due, "notes": notes}),
            json!({"type": "supplierPaid", "name": "x", "amount": due, "notes": notes}),
        ] {
            assert_eq!(read(&event(body), NOW).err(), None, "{about}");
        }
    }
}
