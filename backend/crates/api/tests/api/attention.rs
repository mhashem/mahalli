//! `GET /reports/attention`: what an owner should look at today.
use std::time::Duration;

use serde_json::{Value, json};
use sqlx::PgPool;

use crate::reports::sold;
use crate::support::{Client, PASSWORD, Server, branch, manager};
use crate::till::{Till, event};

const DAY: Duration = Duration::from_secs(24 * 3600);
const SECOND: Duration = Duration::from_secs(1);
const NOBODY: &str = "77aa77aa-0000-4000-8000-000000000001";

async fn attention(who: &Client<'_>) -> Value {
    let reply = who.get("/reports/attention").await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    reply.body
}

/// What is said of one kind, without the text, which must be there.
async fn of(who: &Client<'_>, kind: &str) -> Vec<Value> {
    let all = attention(who).await;
    let mut found: Vec<Value> = all["items"].as_array().unwrap().clone();
    found.retain(|x| x["kind"] == kind);
    assert_eq!(all["counts"][kind], json!(found.len()));
    for one in &mut found {
        let text = one.as_object_mut().unwrap().remove("text").unwrap();
        assert!(!text.as_str().unwrap().is_empty());
    }
    found
}

fn item(server: &Server, id: &str, min: i64) -> Value {
    event(
        server,
        json!({ "type": "itemSaved", "item": { "id": id, "name": format!("غرض {id}"), "cat": "food", "price": 100,
                "cost": 60, "min": min, "barcode": "" } }),
    )
}

fn counted(server: &Server, id: &str, qty: i64) -> Value {
    event(
        server,
        json!({ "type": "stockCounted", "itemId": id, "qty": qty }),
    )
}

fn paid(server: &Server, amount: i64) -> Value {
    event(
        server,
        json!({ "type": "debtPaid", "customerId": "c1", "amount": amount }),
    )
}

fn closed(server: &Server, u: i64, l: i64) -> Value {
    event(
        server,
        json!({ "type": "shiftClosed", "countedU": u, "countedL": l }),
    )
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_item_at_its_least_or_under_is_low(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &id).await;
    let mut events: Vec<Value> = ["a", "b", "c", "d", "gone"].map(|x| item(&server, x, 5)).into();
    // d was never counted
    for (item, qty) in [("a", 5), ("b", 6), ("c", 0), ("gone", 0)] {
        events.push(counted(&server, item, qty));
    }
    events.push(event(&server, json!({ "type": "itemRemoved", "itemId": "gone" })));
    till.sync(&events).await;
    let low = |item: &str, stock: i64| {
        json!({ "kind": "low_stock", "branchId": id, "branchName": "الفرع الأول", "itemId": item,
                "name": format!("غرض {item}"), "stock": stock, "min": 5 })
    };
    assert_eq!(of(&owner, "low_stock").await, [low("c", 0), low("a", 5)]);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_debt_with_nothing_paid_for_21_days_is_named(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let stays = "update sessions set expires_at = '2030-01-01'";
    sqlx::query(stays).execute(&server.db).await.unwrap();
    let mut till = Till::enrol(&server, &owner, &id).await;
    let start = server.now_ms();
    let customer = json!({ "type": "customerSaved", "customerId": "c1", "name": "أبو حسن" });
    till.sync(&[event(&server, customer), sold(&server, NOBODY, 1, "debt", 1000)])
        .await;
    server.pass(21 * DAY - SECOND);
    assert_eq!(of(&owner, "debt").await, [] as [Value; 0]);
    server.pass(SECOND);
    let debt = |balance: i64, since: i64| {
        json!({ "kind": "debt", "branchId": id, "branchName": "الفرع الأول", "customerId": "c1",
                "name": "أبو حسن", "balance": balance, "since": since })
    };
    assert_eq!(of(&owner, "debt").await, [debt(1000, start)]);

    // Paying a part gives three more weeks, buying more does not.
    till.sync(&[paid(&server, 100)]).await;
    assert_eq!(of(&owner, "debt").await, [] as [Value; 0]);
    let paid_at = server.now_ms();
    server.pass(20 * DAY);
    till.sync(&[sold(&server, NOBODY, 2, "debt", 50)]).await;
    server.pass(DAY);
    assert_eq!(of(&owner, "debt").await, [debt(950, paid_at)]);

    // All paid, and a new debt long after: it is counted from the new one.
    till.sync(&[paid(&server, 950)]).await;
    server.pass(100 * DAY);
    assert_eq!(of(&owner, "debt").await, [] as [Value; 0]);
    till.sync(&[sold(&server, NOBODY, 3, "debt", 70)]).await;
    let again = server.now_ms();
    assert_eq!(of(&owner, "debt").await, [] as [Value; 0]);
    server.pass(21 * DAY);
    assert_eq!(of(&owner, "debt").await, [debt(70, again)]);
}

/// Two tills: what one took off yesterday counts, though the other sends an older payment after it.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_last_payment_is_the_latest_and_not_the_last_to_arrive(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let stays = "update sessions set expires_at = '2030-01-01'";
    sqlx::query(stays).execute(&server.db).await.unwrap();
    let mut till = Till::enrol(&server, &owner, &id).await;
    let mut offline = Till::enrol(&server, &owner, &id).await;
    let customer = json!({ "type": "customerSaved", "customerId": "c1", "name": "أبو حسن" });
    till.sync(&[event(&server, customer), sold(&server, NOBODY, 1, "debt", 1000)])
        .await;
    server.pass(DAY);
    let older = paid(&server, 100);
    server.pass(29 * DAY);
    let latest = server.now_ms();
    till.sync(&[paid(&server, 100)]).await;
    offline.sync(&[older]).await;
    server.pass(DAY);
    assert_eq!(of(&owner, "debt").await, [] as [Value; 0]);
    server.pass(20 * DAY);
    let named = of(&owner, "debt").await;
    assert_eq!(named.len(), 1);
    assert_eq!(
        (&named[0]["balance"], &named[0]["since"]),
        (&json!(800), &json!(latest))
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_till_not_seen_for_a_day_is_offline(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &id).await;
    let mut gone = Till::enrol(&server, &owner, &id).await;
    let never = Till::enrol(&server, &owner, &id).await;
    // The clock of the test is not that of the database.
    sqlx::query("update devices set created_at = to_timestamp($1 / 1000.0)")
        .bind(server.now_ms())
        .execute(&server.db)
        .await
        .unwrap();
    till.sync(&[]).await;
    gone.sync(&[]).await;
    let start = server.now_ms();
    owner.delete(&format!("/devices/{}", gone.id)).await;
    server.pass(DAY - SECOND);
    assert_eq!(of(&owner, "offline").await, [] as [Value; 0]);
    server.pass(SECOND);
    let offline = |device: &str, seen: Value| {
        json!({ "kind": "offline", "branchId": id, "branchName": "الفرع الأول", "deviceId": device,
                "name": "الكاسة", "lastSeenAt": seen, "pending": 0 })
    };
    let mut found = of(&owner, "offline").await;
    found.sort_by_key(|x| x["lastSeenAt"].is_null());
    assert_eq!(
        found,
        [offline(&till.id, json!(start)), offline(&never.id, Value::Null)]
    );
    till.sync(&[]).await;
    assert_eq!(of(&owner, "offline").await, [offline(&never.id, Value::Null)]);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_drawer_that_was_short_is_named_for_7_days(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let sami = owner.get("/me").await.id_at("/user/id");
    // Someone of another account, whose name is not ours to show
    let stranger = server
        .owner("03 000 002")
        .await
        .get("/me")
        .await
        .id_at("/user/id");
    let mut till = Till::enrol(&server, &owner, &id).await;
    let short = |at: i64, by: Value, u: i64, l: i64| {
        json!({ "kind": "short_drawer", "branchId": id, "branchName": "الفرع الأول", "at": at, "by": by,
                "diffU": u, "diffL": l })
    };
    // It opened with 50 dollars and 2,000,000 lira.
    let mut first = closed(&server, 4500, 2_000_000);
    first["by"] = json!(sami);
    till.sync(&[first]).await;
    let start = server.now_ms();
    server.pass(DAY);
    let mut second = closed(&server, 5000, 1_900_000);
    second["by"] = json!(stranger);
    let good = [closed(&server, 5000, 1_900_000), closed(&server, 5100, 1_900_000)];
    till.sync(&[&[second], &good[..]].concat()).await;
    let first = short(start, json!({ "id": sami, "name": "سامي" }), -500, 0);
    let second = short(
        server.now_ms(),
        json!({ "id": stranger, "name": null }),
        500,
        -100_000,
    );
    assert_eq!(of(&owner, "short_drawer").await, [second.clone(), first.clone()]);
    server.pass(6 * DAY);
    assert_eq!(of(&owner, "short_drawer").await, [second.clone(), first]);
    server.pass(SECOND);
    assert_eq!(of(&owner, "short_drawer").await, [second]);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn attention_is_for_the_branches_one_sees_that_are_on(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    for id in [&first, &second] {
        let mut till = Till::enrol(&server, &owner, id).await;
        till.sync(&[item(&server, "a", 5), counted(&server, "a", 1)])
            .await;
    }
    owner.create("/users", manager("03 000 002", &[&first])).await;
    let manager = server.sign_in("03 000 002", &PASSWORD).await;
    let stranger = server.owner("03 000 003").await;
    let nothing =
        json!({ "counts": { "offline": 0, "short_drawer": 0, "low_stock": 0, "debt": 0 }, "items": [] });

    let branches = async |who: &Client<'_>| {
        let found = of(who, "low_stock").await;
        found
            .iter()
            .map(|x| x["branchId"].as_str().unwrap().to_owned())
            .collect::<Vec<_>>()
    };
    let mut both = [first.clone(), second.clone()];
    both.sort();
    let mut seen = branches(&owner).await;
    seen.sort();
    assert_eq!(seen, both);
    assert_eq!(branches(&manager).await, std::slice::from_ref(&first));
    assert_eq!(attention(&stranger).await, nothing);
    owner
        .patch(&format!("/branches/{first}"), json!({ "active": false }))
        .await;
    assert_eq!(branches(&owner).await, [second]);
    assert_eq!(attention(&manager).await, nothing);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn of_very_many_the_100_most_urgent_are_named_and_all_are_counted(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let events: Vec<Value> = (0..130)
        .flat_map(|n| {
            let id = format!("i{n}");
            [item(&server, &id, 200), counted(&server, &id, 150 - n)]
        })
        .collect();
    till.sync(&events).await;
    let all = attention(&owner).await;
    assert_eq!(all["counts"]["low_stock"], 130);
    let items = all["items"].as_array().unwrap();
    assert_eq!(items.len(), 100);
    assert_eq!(
        (&items[0]["stock"], &items[99]["stock"]),
        (&json!(21), &json!(120))
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_texts_can_be_shown_as_they_are(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let customer = json!({ "type": "customerSaved", "customerId": "c1", "name": "أبو حسن" });
    let events = [
        event(&server, customer),
        sold(&server, NOBODY, 1, "debt", 123_456),
        item(&server, "a", 5),
        counted(&server, "a", 4),
        item(&server, "b", 5),
        counted(&server, "b", 0),
    ];
    till.sync(&events).await;
    server.pass(22 * DAY);
    till.sync(&[
        closed(&server, 4500, 2_000_000),
        closed(&server, 4500, 750_000),
        closed(&server, 0, 0),
    ])
    .await;
    server.pass(DAY);
    let all = attention(&owner).await;
    let texts: Vec<String> = all["items"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| {
            x["text"]
                .as_str()
                .unwrap()
                .replace(['\u{2066}', '\u{2068}', '\u{2069}'], "")
        })
        .collect();
    let mut drawers = texts[1..4].to_vec();
    drawers.sort();
    assert_eq!(texts[0], "الكاسة بلا اتصال من أكتر من يوم");
    let expected = [
        "الدرج طلع ناقص $5.00",
        "الدرج طلع ناقص $45.00 و750,000 ل.ل",
        "الدرج طلع ناقص 1,250,000 ل.ل",
    ];
    assert_eq!(drawers.len(), expected.len());
    assert!(
        expected.iter().all(|x| drawers.iter().any(|d| d == x)),
        "{drawers:?}"
    );
    assert_eq!(
        texts[4..],
        [
            "غرض b خلص",
            "غرض a قرّب يخلص، باقي 4",
            "أبو حسن عليه $1,234.56 (110,493,000 ل.ل)، وما دفع من أكتر من 3 أسابيع"
        ]
    );
}
