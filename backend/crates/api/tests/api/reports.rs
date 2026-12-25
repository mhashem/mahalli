//! `GET /reports/summary` and `/reports/invoices`: what they answer, for which days, and to whom.
use std::time::Duration;

use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{Client, PASSWORD, Server, branch, manager};
use crate::till::{Till, event};

const HOUR: Duration = Duration::from_secs(3600);

/// A sale of one line for `total`, by someone.
pub fn sold(server: &Server, by: &str, no: u32, pay: &str, total: i64) -> Value {
    let cash = if pay == "usd" { total } else { 0 };
    let customer = (pay == "debt").then_some("c1");
    let mut sale = event(
        server,
        json!({ "type": "sold", "saleId": format!("s{no}"), "no": no, "discount": 0, "total": total,
                "lines": [{ "itemId": "i1", "name": "خبز عربي", "qty": 1, "price": total, "cost": 60 }],
                "rate": 89_500, "pay": pay, "customerId": customer, "paidU": cash, "paidL": 0, "backU": 0,
                "backL": 0 }),
    );
    sale["by"] = json!(by);
    sale
}

async fn sync(till: &mut Till<'_>, events: &[Value]) {
    let answer = till.sync(events).await;
    assert_eq!(answer["rejected"], json!([]), "{answer}");
}

async fn me(client: &Client<'_>) -> String {
    client.get("/me").await.id_at("/user/id")
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_summary_and_its_invoices_look_as_the_contract_says(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &id).await;
    let (sami, nobody) = (me(&owner).await, "77aa77aa-0000-4000-8000-000000000001");
    let undone = sold(&server, &sami, 1004, "usd", 5000);
    let day = [
        event(
            &server,
            json!({ "type": "customerSaved", "customerId": "c1", "name": "أبو حسن" }),
        ),
        sold(&server, &sami, 1001, "usd", 1000),
        sold(&server, nobody, 1002, "debt", 251),
        sold(&server, &sami, 1003, "card", 700),
        event(&server, json!({ "type": "refunded", "saleId": "s1003" })),
        event(&server, json!({ "type": "undone", "eventId": undone["id"] })),
        event(
            &server,
            json!({ "type": "spent", "kind": "كهربا", "amount": 200 }),
        ),
        // 500,000 lira at that rate: 559 cents, whatever the rate is later
        event(
            &server,
            json!({ "type": "spent", "kind": "مي", "amount": 559,
                    "notes": { "paidU": 0, "paidL": 500_000, "backU": 0, "backL": 0, "rate": 89_500 } }),
        ),
        event(&server, json!({ "type": "rateSet", "rate": 100_000 })),
        event(
            &server,
            json!({ "type": "cashTaken", "tookU": 5000, "tookL": 2_000_000, "note": "", "rate": 100_000 }),
        ),
        // neither of these is a sale, an expense or a profit
        event(
            &server,
            json!({ "type": "debtBefore", "customerId": "c1", "amount": 1000, "owedU": 1000, "owedL": 0,
                    "rate": 100_000 }),
        ),
        event(
            &server,
            json!({ "type": "debtPaid", "customerId": "c1", "amount": 1251,
                    "notes": { "paidU": 0, "paidL": 1_251_000, "backU": 0, "backL": 0, "rate": 100_000 } }),
        ),
    ];
    sync(&mut till, &[&[undone], &day[..]].concat()).await;

    let got = owner.get("/reports/summary?from=2025-12-31&to=2026-01-01").await;
    assert_eq!(got.status, 200, "{}", got.body);
    let hours: Vec<Value> = (0..24)
        .map(|h| json!({ "hour": h, "sales": if h == 10 { 1251 } else { 0 } }))
        .collect();
    let expected = json!({
        "from": "2025-12-31", "to": "2026-01-01",
        "sales": 1251, "profit": 1131, "spent": 759, "taken": { "u": 5000, "l": 2_000_000 }, "count": 2, "average": 626,
        "days": [{ "day": "2025-12-31", "sales": 0 }, { "day": "2026-01-01", "sales": 1251 }],
        "hours": hours,
        "pay": [{ "pay": "usd", "sales": 1000 }, { "pay": "lbp", "sales": 0 }, { "pay": "card", "sales": 0 },
                { "pay": "debt", "sales": 251 }],
        "users": [{ "id": sami, "name": "سامي", "sales": 1000 }, { "id": nobody, "name": null, "sales": 251 }],
        "branches": [{ "id": id, "name": "الفرع الأول", "sales": 1251, "count": 2 }],
        "top": [{ "name": "خبز عربي", "qty": 2, "sales": 1251 }],
        "others": { "qty": 0, "sales": 0 },
    });
    assert_eq!(got.body, expected);

    let got = owner.get("/reports/invoices").await.body;
    let numbers: Vec<&Value> = got["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| &x["no"])
        .collect();
    assert_eq!(json!(numbers), json!([1003, 1002, 1001]), "the newest first");
    assert_eq!(got["next"], Value::Null);
    let expected = json!({
        "saleId": "s1002", "no": 1002, "at": server.now_ms(),
        "branch": { "id": id, "name": "الفرع الأول" }, "by": { "id": nobody, "name": null },
        "pay": "debt", "customer": "أبو حسن", "total": 251, "discount": 0, "rate": 89_500, "refunded": false,
    });
    assert_eq!(got["items"][1], expected);
    assert_eq!(got["items"][0]["refunded"], true);
    assert_eq!(got["items"][0]["customer"], Value::Null);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_days_it_is_today_by_the_clock_of_the_shop(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let days = async |path: &str| {
        let got = owner.get(path).await.body;
        (got["from"].clone(), got["to"].clone())
    };
    let day = |from: &str, to: &str| (json!(from), json!(to));
    assert_eq!(days("/reports/summary").await, day("2026-01-01", "2026-01-01"));
    // 21:59 and then 22:00 UTC: midnight in Beirut
    server.pass(14 * HOUR - Duration::from_secs(60));
    assert_eq!(days("/reports/summary").await, day("2026-01-01", "2026-01-01"));
    server.pass(Duration::from_secs(60));
    assert_eq!(days("/reports/summary").await, day("2026-01-02", "2026-01-02"));
    assert_eq!(
        days("/reports/summary?from=2025-12-27").await,
        day("2025-12-27", "2026-01-02")
    );
    assert_eq!(
        days("/reports/summary?to=2025-12-27").await,
        day("2025-12-27", "2025-12-27")
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_report_covers_1_to_400_days_that_exist(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let longest = owner.get("/reports/summary?from=2025-01-01&to=2026-02-04").await;
    assert_eq!(longest.body["days"].as_array().unwrap().len(), 400);
    let bad = [
        "from=2025-01-01&to=2026-02-05",
        "from=2026-01-02&to=2026-01-01",
        "from=2026-01-02",
        "from=2026-02-30&to=2026-03-01",
        "from=1.1.2026",
        "from=-999-01-01&to=-999-01-01",
        "from=%2B2026-01-01",
        "to=",
        "branch=b1",
    ];
    for path in ["summary", "invoices", "invoices.csv"] {
        for query in bad {
            let reply = owner.get(&format!("/reports/{path}?{query}")).await;
            assert_eq!(reply.status, 400, "{path}?{query}: {}", reply.body);
            reply.refused(400, "bad_request");
        }
    }
    // The ends of what a day can be written as do not break anything.
    for day in ["0001-01-01", "9999-12-31"] {
        let reply = owner.get(&format!("/reports/summary?from={day}&to={day}")).await;
        assert_eq!((reply.status, &reply.body["sales"]), (200, &json!(0)));
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_gets_only_the_branches_given(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let sami = me(&owner).await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    for (id, total) in [(&first, 100), (&second, 7000)] {
        let mut till = Till::enrol(&server, &owner, id).await;
        sync(&mut till, &[sold(&server, &sami, 1001, "usd", total)]).await;
    }
    owner.create("/users", manager("03 000 002", &[&first])).await;
    owner.create("/users", manager("03 000 003", &[])).await;
    let manager = server.sign_in("03 000 002", &PASSWORD).await;
    let without = server.sign_in("03 000 003", &PASSWORD).await;
    let stranger = server.owner("03 000 004").await;

    let sales = async |who: &Client<'_>, query: &str| {
        let got = who.get(&format!("/reports/summary{query}")).await.body;
        (got["sales"].clone(), got["branches"].as_array().unwrap().len())
    };
    assert_eq!(sales(&owner, "").await, (json!(7100), 2));
    assert_eq!(
        sales(&owner, &format!("?branch={second}")).await,
        (json!(7000), 1)
    );
    assert_eq!(sales(&manager, "").await, (json!(100), 1));
    assert_eq!(
        sales(&manager, &format!("?branch={first}")).await,
        (json!(100), 1)
    );
    assert_eq!(sales(&without, "").await, (json!(0), 0));
    assert_eq!(sales(&stranger, "").await, (json!(0), 1));

    let listed = manager.get("/reports/invoices").await.body;
    assert_eq!(listed["items"].as_array().unwrap().len(), 1);
    assert_eq!(listed["items"][0]["branch"]["id"], json!(first));
    let file = manager.get("/reports/invoices.csv").await.body;
    assert!(file.as_str().unwrap().contains("1.00") && !file.as_str().unwrap().contains("70.00"));
    for path in ["summary", "invoices", "invoices.csv"] {
        let path = format!("/reports/{path}?branch={second}");
        manager.get(&path).await.refused(403, "forbidden");
        without.get(&path).await.refused(403, "forbidden");
        stranger.get(&path).await.refused(404, "not_found");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn invoices_come_in_pages(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let sami = me(&owner).await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let sales: Vec<Value> = (1..=5).map(|n| sold(&server, &sami, n, "usd", 100)).collect();
    sync(&mut till, &sales).await;

    let mut numbers = Vec::new();
    let mut path = "/reports/invoices?limit=2".to_owned();
    loop {
        let page = owner.get(&path).await.body;
        numbers.extend(
            page["items"]
                .as_array()
                .unwrap()
                .iter()
                .map(|x| x["no"].as_i64().unwrap()),
        );
        let Some(next) = page["next"].as_str() else { break };
        path = format!("/reports/invoices?limit=2&cursor={next}");
    }
    assert_eq!(numbers, [5, 4, 3, 2, 1]);

    let nil = uuid::Uuid::nil();
    for query in [
        "limit=0".to_owned(),
        "limit=201".to_owned(),
        "limit=x".to_owned(),
        "cursor=x".to_owned(),
        format!("cursor=1.{nil}"),
        format!("cursor=-1.{nil}.1"),
        format!("cursor={}.{nil}.1", i64::MAX),
    ] {
        let reply = owner.get(&format!("/reports/invoices?{query}")).await;
        assert_eq!(reply.status, 400, "{query}");
    }
}
