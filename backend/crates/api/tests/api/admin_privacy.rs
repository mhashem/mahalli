//! What an admin may never see, and what is written down about what they do.
use std::collections::BTreeSet;

use mahalli_api::{Auth, routes};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::support::{Client, Server, branch, cashier};

/// Every name in an admin answer. One that is not here fails the test until someone has thought about it.
const KNOWN: &[&str] = &[
    "account",
    "accounts",
    "action",
    "active",
    "amountCents",
    "area",
    "at",
    "attention",
    "baseCents",
    "admin",
    "branchList",
    "branches",
    "by",
    "details",
    "devices",
    "devicesOnline",
    "discount",
    "discountPct",
    "discountUntil",
    "id",
    "lastSeenAt",
    "late",
    "limit",
    "monthlyCents",
    "months",
    "name",
    "next",
    "note",
    "number",
    "offer",
    "paidUntil",
    "pct",
    "pending",
    "perBranchCents",
    "perUserCents",
    "phone",
    "plan",
    "planId",
    "revoked",
    "status",
    "subscription",
    "target",
    "trials",
    "until",
    "used",
    "users",
    "version",
];

/// Marks what the shop's own data is, so it can be recognised anywhere.
const SECRET: &str = "سر-المحل";
const SECRET_NUMBER: i64 = 7_654_321;

async fn fill_with_secrets(server: &Server, owner: &Client<'_>) {
    let mut body = branch("الفرع التاني");
    body["openU"] = json!(SECRET_NUMBER);
    body["rate"] = json!(SECRET_NUMBER);
    let id = owner.create("/branches", body).await;
    let user = owner.get("/me").await.id_at("/user/id");
    let line =
        json!({ "itemId": SECRET, "name": SECRET, "qty": 1, "price": SECRET_NUMBER, "cost": SECRET_NUMBER });
    let events = [
        json!({ "type": "itemSaved", "item": { "id": SECRET, "name": SECRET, "cat": "food", "price": SECRET_NUMBER,
                "cost": SECRET_NUMBER, "min": 0, "barcode": SECRET } }),
        json!({ "type": "customerSaved", "customerId": SECRET, "name": SECRET }),
        json!({ "type": "sold", "saleId": SECRET, "no": SECRET_NUMBER, "lines": [line], "discount": 0,
                "total": SECRET_NUMBER, "rate": SECRET_NUMBER, "pay": "debt", "customerId": SECRET,
                "paidU": 0, "paidL": 0, "backU": 0, "backL": 0 }),
        json!({ "type": "debtPaid", "customerId": SECRET, "amount": SECRET_NUMBER }),
    ];
    let events = events.map(|body| serde_json::from_value(body).unwrap()).to_vec();
    let mut conn = server.db.acquire().await.unwrap();
    let ids: [Uuid; 2] = [id.parse().unwrap(), user.parse().unwrap()];
    mahalli_store::events::append(&mut conn, ids[0], ids[1], OffsetDateTime::UNIX_EPOCH, events)
        .await
        .unwrap();
    owner.enrol(&id).await;
    // What a later part of the server could write down about a shop's own doings.
    sqlx::query(
        "insert into audit (account_id, by_user, action, target, details)
         select account_id, id, 'item_changed', id, jsonb_build_object('name', $1::text, 'price', $2::bigint) from users",
    )
    .bind(SECRET)
    .bind(SECRET_NUMBER)
    .execute(&server.db)
    .await
    .unwrap();
}

#[track_caller]
fn check(path: &str, value: &Value, at_top: bool) {
    match value {
        Value::Object(fields) => {
            for (name, value) in fields {
                let page = at_top && name == "items";
                assert!(page || KNOWN.contains(&name.as_str()), "{path}: {name}");
                check(path, value, false);
            }
        }
        Value::Array(list) => list.iter().for_each(|v| check(path, v, false)),
        Value::String(text) => assert!(!text.contains(SECRET), "{path}: {text}"),
        Value::Number(n) => assert_ne!(n.as_i64(), Some(SECRET_NUMBER), "{path}"),
        Value::Null | Value::Bool(_) => {}
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn no_admin_answer_holds_what_a_shop_sells(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    fill_with_secrets(&server, &owner).await;
    let admin = server.admin().await;
    let account = format!("/admin/accounts/{}", owner.account().await);
    let plan = json!({ "name": "عادي", "baseCents": 1_000, "perBranchCents": 500, "perUserCents": 150 });
    let plan_id = admin.create("/admin/plans", plan.clone()).await;

    let calls = [
        ("GET", "/admin/me", "/admin/me".to_owned(), Value::Null),
        ("POST", "/admin/plans", "/admin/plans".into(), plan),
        (
            "PATCH",
            "/admin/plans/{id}",
            format!("/admin/plans/{plan_id}"),
            json!({ "active": true }),
        ),
        (
            "PATCH",
            "/admin/accounts/{id}/subscription",
            format!("{account}/subscription"),
            json!({ "planId": plan_id, "discountPct": 10, "discountUntil": server.now_ms() + 1_000 }),
        ),
        (
            "POST",
            "/admin/accounts/{id}/payments",
            format!("{account}/payments"),
            json!({ "amountCents": 1_000, "months": 1, "note": "كاش" }),
        ),
        (
            "PATCH",
            "/admin/accounts/{id}",
            account.clone(),
            json!({ "active": true }),
        ),
        (
            "PATCH",
            "/admin/offer",
            "/admin/offer".into(),
            json!({ "limit": 10, "discountPct": 50, "months": 3 }),
        ),
        ("GET", "/admin/offer", "/admin/offer".into(), Value::Null),
        ("GET", "/admin/plans", "/admin/plans".into(), Value::Null),
        ("GET", "/admin/overview", "/admin/overview".into(), Value::Null),
        ("GET", "/admin/accounts", "/admin/accounts".into(), Value::Null),
        ("GET", "/admin/accounts/{id}", account.clone(), Value::Null),
        (
            "GET",
            "/admin/accounts/{id}/payments",
            format!("{account}/payments"),
            Value::Null,
        ),
        ("GET", "/admin/audit", "/admin/audit".into(), Value::Null),
        ("POST", "/admin/logout", "/admin/logout".into(), json!({})),
    ];
    for (method, _, path, body) in &calls {
        let reply = admin.call(method, path, body).await;
        assert!((200..300).contains(&reply.status), "{path}: {}", reply.body);
        assert_ne!(reply.body, json!([]), "{path} has nothing to look at");
        check(path, &reply.body, true);
    }
    let walked: BTreeSet<_> = calls
        .iter()
        .map(|(method, route, ..)| (*method, *route))
        .collect();
    let routes = routes();
    let admins = routes.list().iter().filter(|r| r.auth == Auth::Admin);
    let all: BTreeSet<_> = admins.map(|r| (r.method.as_str(), r.path)).collect();
    assert_eq!(walked, all, "every admin route is walked");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn every_change_is_written_down(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let id = owner.account().await;
    let account = format!("/admin/accounts/{id}");
    let until = server.now_ms() + 1_000;
    let plan = json!({ "name": "عادي", "baseCents": 1_000, "perBranchCents": 500, "perUserCents": 150 });
    let plan = admin.create("/admin/plans", plan).await;
    let changes = [
        (format!("/admin/plans/{plan}"), json!({ "baseCents": 2_000 })),
        (
            format!("{account}/subscription"),
            json!({ "planId": plan, "discountPct": 10, "discountUntil": until }),
        ),
        (account.clone(), json!({ "active": false })),
        // Refused, so nothing happened and nothing is written.
        (
            "/admin/accounts/00000000-0000-4000-8000-000000000000".into(),
            json!({ "active": false }),
        ),
    ];
    for (path, body) in changes {
        admin.patch(&path, body).await;
    }
    let payment = json!({ "amountCents": 1_000, "months": 1, "note": "كاش" });
    admin.post(&format!("{account}/payments"), payment).await;

    let rows = admin.get("/admin/audit?limit=5").await.body;
    let rows = rows["items"].as_array().unwrap();
    let said: Vec<_> = rows
        .iter()
        .map(|r| (r["action"].as_str().unwrap(), r["details"].clone()))
        .collect();
    assert_eq!(
        said,
        [
            (
                "payment_added",
                json!({ "amountCents": 1_000, "months": 1, "offer": false })
            ),
            ("account_changed", json!({ "active": false })),
            (
                "subscription_changed",
                json!({ "planId": plan, "discountPct": 10, "discountUntil": until })
            ),
            (
                "plan_changed",
                json!({ "name": null, "baseCents": 2_000, "perBranchCents": null, "perUserCents": null, "active": null })
            ),
            (
                "plan_added",
                json!({ "name": "عادي", "baseCents": 1_000, "perBranchCents": 500, "perUserCents": 150 })
            ),
        ]
    );
    assert!(
        rows.iter()
            .all(|r| r["by"] == json!({ "name": "نور", "admin": true }))
    );
    assert_eq!(rows[1]["account"], json!({ "id": id, "name": "دكان الحي" }));
    assert_eq!(rows[4]["account"], Value::Null);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_audit_is_paged_and_told_apart_by_account(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    owner.create("/users", cashier(&[&first])).await;
    server.owner("03 000 002").await;
    let admin = server.admin().await;

    let path = format!("/admin/audit?account={}&limit=2", owner.account().await);
    let page = admin.get(&path).await.body;
    let rest = admin
        .get(&format!("{path}&cursor={}", page["next"].as_str().unwrap()))
        .await
        .body;
    let row = |n: &Value| {
        assert_eq!(n["by"], json!({ "name": "سامي", "admin": false }));
        n["action"].as_str().unwrap().to_owned()
    };
    let actions: Vec<_> = [&page["items"][0], &page["items"][1], &rest["items"][0]]
        .map(row)
        .into();
    assert_eq!(actions, ["user_added", "branch_added", "account_opened"]);
    assert_eq!(rest["next"], Value::Null);
    // Two accounts opened, one user and one admin made.
    let all = admin.get("/admin/audit").await.body;
    assert_eq!(all["items"].as_array().unwrap().len(), 6);
    assert_eq!(all["items"][0]["action"], "admin_added");
    assert_eq!(all["items"][0]["by"], Value::Null);
}
