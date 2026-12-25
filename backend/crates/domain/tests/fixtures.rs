//! The till's tests read the same files (web/test/fixtures.test.ts), so the two sides cannot drift apart.

#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

use mahalli_domain::check;
use mahalli_domain::event::ShopEvent;
use mahalli_domain::invoice::invoice_label;
use mahalli_domain::money::{Cash, change, covers, pay_off, to_lira};
use mahalli_domain::state::fold;
use mahalli_domain::subscription::{Discount, Plan, Status, monthly, status};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

fn fixture<T: DeserializeOwned>(name: &str) -> T {
    let path = format!("{}/../../../fixtures/{name}.json", env!("CARGO_MANIFEST_DIR"));
    serde_json::from_str(&std::fs::read_to_string(path).unwrap()).unwrap()
}

fn events(list: &[Value]) -> Vec<ShopEvent> {
    list.iter().map(|e| ShopEvent::deserialize(e).unwrap()).collect()
}

/// Compared as JSON, so a field that one side has and the other lacks shows too.
fn assert_adds_up(name: &str, list: &[Value], expected: &Value) {
    let state = serde_json::to_value(fold(&events(list))).unwrap();
    for (key, value) in expected.as_object().unwrap() {
        assert_eq!(&state[key], value, "{name}: {key}");
    }
    assert_eq!(&state, expected, "{name}");
}

#[test]
fn states_by_hand_add_up() {
    #[derive(Deserialize)]
    struct Case {
        name: String,
        events: Vec<Value>,
        state: Value,
    }
    for case in fixture::<Vec<Case>>("states") {
        assert_adds_up(&case.name, &case.events, &case.state);
    }
}

#[derive(Deserialize)]
struct History {
    seed: u32,
    events: Vec<Value>,
    state: Value,
}

#[test]
fn random_histories_add_up_to_what_the_till_says() {
    let all = fixture::<Vec<History>>("histories");
    assert_eq!(all.len(), 200);
    for h in all {
        assert_adds_up(&format!("history {}", h.seed), &h.events, &h.state);
    }
}

#[test]
fn everything_the_till_writes_is_accepted_and_written_back_the_same() {
    for json in fixture::<Vec<History>>("histories")
        .iter()
        .flat_map(|h| &h.events)
    {
        let event = check::read(json, json["at"].as_i64().unwrap()).unwrap();
        assert_eq!(&serde_json::to_value(event).unwrap(), json);
    }
}

#[test]
fn money_follows_the_till() {
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Cases {
        to_lira: Vec<ToLira>,
        covers: Vec<Covers>,
        change: Vec<Change>,
    }
    #[derive(Deserialize)]
    struct ToLira {
        cents: i64,
        rate: i64,
        lira: i64,
    }
    #[derive(Deserialize)]
    struct Covers {
        due: i64,
        rate: i64,
        paid: Cash,
        covers: bool,
    }
    #[derive(Deserialize)]
    struct Change {
        due: i64,
        rate: i64,
        paid: Cash,
        back: Cash,
    }
    let cases: Cases = fixture("money");
    for c in cases.to_lira {
        assert_eq!(
            to_lira(c.cents, c.rate),
            c.lira,
            "{} cents at {}",
            c.cents,
            c.rate
        );
    }
    for c in cases.covers {
        assert_eq!(
            covers(c.due, c.paid, c.rate),
            c.covers,
            "{:?} for {}",
            c.paid,
            c.due
        );
    }
    for c in cases.change {
        assert_eq!(
            change(c.due, c.paid, c.rate),
            c.back,
            "{:?} for {}",
            c.paid,
            c.due
        );
    }
}

#[test]
fn notes_for_a_debt_follow_the_till() {
    #[derive(Deserialize)]
    struct PayOff {
        due: i64,
        rate: i64,
        paid: Cash,
        amount: i64,
        back: Cash,
    }
    let cases = fixture::<Value>("money")["payOff"].take();
    let cases: Vec<PayOff> = serde_json::from_value(cases).unwrap();
    assert!(cases.len() >= 10);
    for c in cases {
        assert_eq!(
            pay_off(c.due, c.paid, c.rate),
            (c.amount, c.back),
            "{:?} off a debt of {}",
            c.paid,
            c.due
        );
    }
}

#[test]
fn subscriptions_follow_the_cases() {
    #[derive(Deserialize)]
    struct Cases {
        monthly: Vec<Monthly>,
        status: Vec<StatusCase>,
    }
    #[derive(Deserialize)]
    struct Monthly {
        name: String,
        plan: Plan,
        branches: i64,
        users: i64,
        discount: Option<Discount>,
        now: i64,
        cents: i64,
    }
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct StatusCase {
        name: String,
        trial_ends: i64,
        paid_until: Option<i64>,
        now: i64,
        status: Status,
    }
    let cases: Cases = fixture("subscription");
    for c in cases.monthly {
        assert_eq!(
            monthly(&c.plan, c.branches, c.users, c.discount.as_ref(), c.now),
            c.cents,
            "{}",
            c.name
        );
    }
    for c in cases.status {
        assert_eq!(status(c.trial_ends, c.paid_until, c.now), c.status, "{}", c.name);
    }
}

/// The till looks before it writes, so it must refuse exactly what `check` refuses.
#[test]
fn takes_and_refuses_the_same_as_the_till() {
    #[derive(Deserialize)]
    struct Case {
        name: String,
        body: Value,
        refused: Option<String>,
    }
    let cases = fixture::<Vec<Case>>("limits");
    assert!(cases.len() > 40);
    for Case {
        name,
        mut body,
        refused,
    } in cases
    {
        body["id"] = "00000000-0000-4000-8000-000000000001".into();
        body["by"] = "00000000-0000-4000-8000-000000000002".into();
        body["at"] = 0.into();
        let answer = check::read(&body, 0);
        assert_eq!(answer.is_err(), refused.is_some(), "{name}: {answer:?}");
    }
}

#[test]
fn an_invoice_is_called_the_same_as_on_the_till() {
    #[derive(Deserialize)]
    struct Case {
        no: i64,
        label: String,
    }
    for case in fixture::<Vec<Case>>("invoices") {
        assert_eq!(invoice_label(case.no), case.label);
    }
}
