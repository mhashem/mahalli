//! What `POST /sync` refuses, puts off and never refuses, and what else it says.
use std::time::Duration;

use mahalli_domain::check::MAX_AHEAD_MS;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{Server, cashier, manager};
use crate::till::{Till, event, id, sale};

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn one_bad_event_is_named_and_the_others_are_taken(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let mut wrong_total = sale(&server, 1);
    wrong_total["total"] = json!(301);
    let unknown = event(&server, json!({ "type": "flew" }));
    let nobody = json!({ "type": "rateSet" });
    let good = [sale(&server, 2), sale(&server, 3), sale(&server, 4)];
    let batch = [
        &good[0],
        &wrong_total,
        &good[1],
        &unknown,
        &nobody,
        &json!(7),
        &good[2],
    ]
    .map(Clone::clone);
    let answer = till.sync(&batch).await;
    assert_eq!(answer["accepted"], json!(good.each_ref().map(id)));
    let rejected = answer["rejected"].as_array().unwrap();
    let named: Vec<_> = rejected.iter().map(id).collect();
    assert_eq!(
        named,
        [id(&wrong_total), id(&unknown), &Value::Null, &Value::Null]
    );
    assert_eq!(rejected[0]["reason"], "total: not the lines less the discount");
    assert!(rejected[1]["reason"].as_str().unwrap().starts_with("shape: "));
    assert_eq!(till.log.len(), 4);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn half_an_emoji_refuses_its_own_event_only(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let half = event(
        &server,
        json!({ "type": "customerSaved", "customerId": "c", "name": "HALF" }),
    );
    let good = sale(&server, 1);
    let text = till.body(&[half.clone(), good.clone()]).to_string();
    let reply = till.post_text(text.replace("HALF", "\\ud83d")).await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    assert_eq!(reply.body["accepted"], json!([id(&good)]));
    assert_eq!(&reply.body["rejected"][0]["id"], id(&half));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_event_from_too_far_ahead_waits_until_its_time(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let mut early = sale(&server, 1);
    early["at"] = json!(server.now_ms() + MAX_AHEAD_MS + 1000);
    let back = event(&server, json!({ "type": "undone", "eventId": id(&early) }));
    let good = sale(&server, 2);
    let answer = till.sync(&[early.clone(), good.clone(), back.clone()]).await;
    assert_eq!(answer["retry"], json!([id(&early), id(&back)]));
    assert_eq!(
        (&answer["accepted"], &answer["rejected"]),
        (&json!([id(&good)]), &json!([]))
    );

    server.pass(Duration::from_secs(2));
    let answer = till.sync(&[early.clone()]).await;
    assert_eq!(
        (&answer["accepted"], &answer["retry"]),
        (&json!([id(&early)]), &json!([]))
    );
    assert_eq!(till.log.len(), 3);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_revoked_till_gets_401_and_stores_nothing(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    owner.delete(&format!("/devices/{}", till.id)).await;
    till.post(till.body(&[sale(&server, 1)]))
        .await
        .refused(401, "unauthorized");
    assert_eq!(server.count("select count(*) from events").await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_late_or_stopped_account_and_a_closed_branch_still_sync(db: PgPool) {
    let server = Server::new(db.clone());
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    assert_eq!(till.sync(&[]).await["subscription"], json!({ "status": "trial" }));
    server.pass(Duration::from_secs(60 * 86_400));
    sqlx::raw_sql("update accounts set active = false; update branches set active = false")
        .execute(&db)
        .await
        .unwrap();
    let sold = sale(&server, 1);
    let answer = till.sync(std::slice::from_ref(&sold)).await;
    assert_eq!(answer["accepted"], json!([id(&sold)]));
    assert_eq!(answer["subscription"], json!({ "status": "late" }));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_till_learns_who_can_sign_in_there(db: PgPool) {
    let server = Server::new(db.clone());
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let mut till = Till::enrol(&server, &owner, &branch).await;
    assert_eq!(till.sync(&[]).await["people"], json!([]), "nobody has a pin");

    let id = owner.create("/users", cashier(&[&branch])).await;
    let gone = owner.create("/users", cashier(&[&branch])).await;
    owner
        .patch(&format!("/users/{gone}"), json!({ "active": false }))
        .await;
    owner.create("/users", manager("03 000 002", &[&branch])).await; // no pin
    let other = owner
        .create("/branches", crate::support::branch("فرع تاني"))
        .await;
    owner.create("/users", cashier(&[&other])).await;
    let owner_id = owner.get("/me").await.id_at("/user/id");
    owner
        .patch(&format!("/users/{owner_id}"), json!({ "pin": "4321" }))
        .await;
    let stranger = server.owner("03 000 009").await;
    stranger
        .create("/users", cashier(&[&stranger.first_branch().await]))
        .await;

    let answer = till.sync(&[]).await;
    assert_eq!(answer["branch"], json!({ "name": "الفرع الأول" }));
    let people = answer["people"].as_array().unwrap();
    let who: Vec<_> = people
        .iter()
        .map(|p| (&p["id"], &p["name"], &p["role"]))
        .collect();
    assert_eq!(
        who,
        [
            (&json!(owner_id), &json!("سامي"), &json!("owner")),
            (&json!(id), &json!("علي"), &json!("cashier"))
        ]
    );
    let cashier = &people[1];
    assert_eq!(cashier.as_object().unwrap().len(), 5);
    let same: bool = sqlx::query_scalar(
        "select pin_salt = decode($2, 'hex') and pin_hash = decode($3, 'hex') from users where id = $1::uuid",
    )
    .bind(id)
    .bind(cashier["pinSalt"].as_str().unwrap())
    .bind(cashier["pinHash"].as_str().unwrap())
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(same);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_portal_sees_what_a_till_says_of_itself(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let till = Till::enrol(&server, &owner, &branch).await;
    let mut body = till.body(&[]);
    body["pending"] = json!(12);
    body["version"] = json!(format!("2.1\u{0}{}", "x".repeat(100)));
    assert_eq!(till.post(body).await.status, 200);
    let device = &owner.get(&format!("/branches/{branch}/devices")).await.body[0];
    assert_eq!(
        (&device["pending"], &device["lastSeenAt"]),
        (&json!(12), &json!(server.now_ms()))
    );
    assert_eq!(device["version"], format!("2.1{}", "x".repeat(37)));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_call_with_too_many_events_or_a_bad_shape_is_refused(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let many: Vec<Value> = (0..501).map(|n| sale(&server, n)).collect();
    till.post(till.body(&many)).await.refused(400, "bad_request");
    till.post(json!({ "events": 1 }))
        .await
        .refused(400, "bad_request");
    let mut before_the_first = till.body(&[]);
    before_the_first["after"] = json!(-1);
    till.post(before_the_first).await.refused(400, "bad_request");
    assert_eq!(server.count("select count(*) from events").await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_id_that_another_branch_used_is_new_here(db: PgPool) {
    let server = Server::new(db);
    let (first, second) = (server.owner("03 000 001").await, server.owner("03 000 002").await);
    let mut a = Till::enrol(&server, &first, &first.first_branch().await).await;
    let mut b = Till::enrol(&server, &second, &second.first_branch().await).await;
    let sold = sale(&server, 1);
    a.sync(std::slice::from_ref(&sold)).await;
    b.sync(&[]).await;
    assert_eq!(b.log.len(), 1, "nothing of the other account comes down");
    b.sync(std::slice::from_ref(&sold)).await;
    assert_eq!((b.log.len(), a.log.len()), (2, 2));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn what_belongs_to_something_that_waits_waits_too(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let saved = |id: &str| {
        json!({ "type": "itemSaved", "item": { "id": id, "name": id, "cat": "food", "price": 100, "cost": 60,
                "min": 0, "barcode": "" } })
    };
    let mut early = [
        event(&server, saved("new")),
        event(
            &server,
            json!({ "type": "customerSaved", "customerId": "c", "name": "c" }),
        ),
        sale(&server, 1),
    ];
    for e in &mut early {
        e["at"] = json!(server.now_ms() + MAX_AHEAD_MS + 1000);
    }
    let mut on_credit = sale(&server, 2);
    for (key, value) in [
        ("pay", json!("debt")),
        ("customerId", json!("c")),
        ("paidU", json!(0)),
        ("backU", json!(0)),
    ] {
        on_credit[key] = value;
    }
    let mut of_the_new = sale(&server, 3);
    of_the_new["lines"][1]["itemId"] = json!("new");
    let waiting = [
        event(
            &server,
            json!({ "type": "refunded", "saleId": early[2]["saleId"] }),
        ),
        event(
            &server,
            json!({ "type": "debtPaid", "customerId": "c", "amount": 500 }),
        ),
        event(
            &server,
            json!({ "type": "debtBefore", "customerId": "c", "amount": 800, "owedU": 800, "owedL": 0,
                    "rate": 89500 }),
        ),
        event(
            &server,
            json!({ "type": "stockCounted", "itemId": "new", "qty": 9 }),
        ),
        event(
            &server,
            json!({ "type": "stockReceived", "itemId": "new", "qty": 3 }),
        ),
        event(&server, saved("new")),
        event(
            &server,
            json!({ "type": "customerSaved", "customerId": "c", "name": "other" }),
        ),
        event(
            &server,
            json!({ "type": "refunded", "saleId": on_credit["saleId"] }),
        ),
        event(&server, json!({ "type": "itemRemoved", "itemId": "new" })),
    ];
    let free = [
        sale(&server, 4),
        event(
            &server,
            json!({ "type": "debtPaid", "customerId": "d", "amount": 1 }),
        ),
    ];
    let mut call = early.to_vec();
    call.extend([on_credit, of_the_new]);
    call.extend(waiting);
    let ids: Vec<_> = call.iter().map(|e| id(e).clone()).collect();
    call.extend(free.clone());
    let answer = till.sync(&call).await;
    assert_eq!(answer["retry"], json!(ids));
    assert_eq!(answer["accepted"], json!(free.each_ref().map(id)));

    server.pass(Duration::from_secs(2));
    let answer = till.sync(&call).await;
    assert_eq!((&answer["retry"], &answer["rejected"]), (&json!([]), &json!([])));
    assert_eq!(
        server.count("select balance from customers where id = 'c'").await,
        300
    );
    assert_eq!(server.count("select count(*) from sales where refunded").await, 2);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_busy_branch_is_told_to_come_back_and_does_not_hold_up_the_others(db: PgPool) {
    let server = Server::new(db.clone());
    let owner = server.owner("03 000 001").await;
    let busy = owner.first_branch().await;
    let till = Till::enrol(&server, &owner, &busy).await;
    let mut lock = db.begin().await.unwrap();
    sqlx::query("select from branches where id = $1::uuid for update")
        .bind(&busy)
        .execute(&mut *lock)
        .await
        .unwrap();
    let batch = [sale(&server, 1)];
    let start = std::time::Instant::now();
    let path = format!("/branches/{busy}/devices");
    let (reply, enrolled) = tokio::join!(
        till.post(till.body(&batch)),
        owner.post(&path, json!({ "name": "x" }))
    );
    assert!(start.elapsed() < Duration::from_secs(5), "{:?}", start.elapsed());
    for reply in [reply, enrolled] {
        reply.refused(429, "too_many");
        assert!(reply.headers.contains_key("retry-after"));
    }
    lock.rollback().await.unwrap();
    assert_eq!(
        till.post(till.body(&batch)).await.body["accepted"],
        json!([id(&batch[0])])
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_event_that_says_its_id_twice_is_known_by_the_last(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let till = Till::enrol(&server, &owner, &owner.first_branch().await).await;
    let sold = sale(&server, 1);
    let text = till.body(std::slice::from_ref(&sold)).to_string();
    let twice = text.replace("\"id\":", "\"id\":\"x\",\"id\":");
    for _ in 0..2 {
        let reply = till.post_text(twice.clone()).await;
        assert_eq!(
            (reply.status, &reply.body["accepted"]),
            (200, &json!([id(&sold)]))
        );
    }
}
