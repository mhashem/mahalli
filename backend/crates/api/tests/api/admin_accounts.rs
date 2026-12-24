use std::time::{Duration, Instant};

use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use sqlx::PgPool;

use crate::support::{Client, PASSWORD, Server, cashier, signup};

const HOUR: Duration = Duration::from_secs(60 * 60);
const DAY: Duration = Duration::from_secs(24 * 60 * 60);

/// Opens an account under this name and gives back its id.
async fn open(server: &Server, name: &str, phone: &str) -> String {
    let mut body = signup(phone);
    body["account"] = json!(name);
    let reply = server.guest().post("/signup", body).await;
    assert_eq!(reply.status, 201, "{}", reply.body);
    reply.id_at("/account/id")
}

async fn names(admin: &Client<'_>, query: &str) -> Vec<String> {
    let reply = admin.get(&format!("/admin/accounts?{query}")).await;
    assert_eq!(reply.status, 200, "{}", reply.body);
    let items = reply.body["items"].as_array().unwrap().iter();
    items.map(|a| a["name"].as_str().unwrap().to_owned()).collect()
}

/// What a till says at its sync, `ago` before the server's clock.
async fn seen(server: &Server, device: &str, ago: Duration, pending: i32) {
    let at = server.now_ms() - i64::try_from(ago.as_millis()).unwrap();
    sqlx::query(
        "update devices set last_seen_at = to_timestamp($2::float8 / 1000), pending = $3 where id = $1::uuid",
    )
    .bind(device)
    .bind(at)
    .bind(pending)
    .execute(&server.db)
    .await
    .unwrap();
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_account_shows_its_branches_people_and_tills(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    owner.create("/users", cashier(&[&branch])).await;
    let (till, _) = owner.enrol(&branch).await;
    seen(&server, &till, HOUR * 2, 7).await;
    let admin = server.admin().await;

    let listed = admin.get("/admin/accounts").await.body;
    let account = &listed["items"][0];
    let seen_at = server.now_ms() - 2 * 60 * 60 * 1000;
    assert_eq!(
        listed,
        json!({ "next": null, "items": [{
            "id": owner.account().await, "name": "دكان الحي", "phone": "+9613000001", "active": true,
            "branches": 1, "users": 2, "lastSeenAt": seen_at, "pending": 7, "attention": [],
            "subscription": {
                "status": "trial", "until": account["subscription"]["until"],
                "plan": null, "discount": null, "monthlyCents": null,
            },
        }]})
    );
    let mut one = admin.get(&path(account)).await.body;
    let branches = one.as_object_mut().unwrap().remove("branchList").unwrap();
    assert_eq!(&one, account);
    assert_eq!(
        branches,
        json!([{
            "id": branch, "name": "الفرع الأول", "area": "صيدا", "active": true,
            "devices": [{ "id": till, "name": "الكاسة", "number": 1, "lastSeenAt": seen_at,
                          "pending": 7, "version": null, "revoked": false }],
        }])
    );
    admin
        .get("/admin/accounts/00000000-0000-4000-8000-000000000000")
        .await
        .refused(404, "not_found");
}

fn path(account: &Value) -> String {
    format!("/admin/accounts/{}", account["id"].as_str().unwrap())
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn accounts_are_found_by_name_and_by_phone(db: PgPool) {
    let server = Server::new(db);
    open(&server, "دكان الحي", "03 123 456").await;
    open(&server, "Mini 100%", "71 000 002").await;
    let admin = server.admin().await;
    for (typed, found) in [
        ("", vec!["Mini 100%", "دكان الحي"]),
        ("الحي", vec!["دكان الحي"]),
        ("mini", vec!["Mini 100%"]),
        ("100%", vec!["Mini 100%"]),
        ("%", vec!["Mini 100%"]),
        ("03 123", vec!["دكان الحي"]),
        ("+961 3 123456", vec!["دكان الحي"]),
        ("٧١ ٠٠٠", vec!["Mini 100%"]),
        ("0", vec!["Mini 100%"]),
        ("ما في", vec![]),
    ] {
        let q = typed.bytes().map(|b| format!("%{b:02x}")).collect::<String>();
        assert_eq!(names(&admin, &format!("q={q}")).await, found, "{typed}");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn attention_is_a_quiet_till_unsent_sales_or_a_late_subscription(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let (till, _) = owner.enrol(&branch).await;
    let (other, _) = owner.enrol(&branch).await;
    let admin = server.admin().await;
    let path = format!("/admin/accounts/{}", owner.account().await);
    let second = Duration::from_secs(1);

    for (ago, pending, reasons) in [
        (Duration::ZERO, 50, json!([])),
        (DAY - second, 0, json!([])),
        (DAY, 0, json!(["offline"])),
        (Duration::ZERO, 51, json!(["unsent"])),
        (DAY * 3, 99, json!(["offline", "unsent"])),
    ] {
        seen(&server, &other, Duration::ZERO, 0).await;
        seen(&server, &till, ago, pending).await;
        assert_eq!(admin.get(&path).await.body["attention"], reasons);
        let listed = names(&admin, "filter=attention").await.len();
        assert_eq!(listed == 1, reasons != json!([]), "{reasons}");
        let counted = &admin.get("/admin/overview").await.body["attention"];
        assert_eq!(*counted, listed);
    }
    // Tills that are not in use any more say nothing.
    owner.delete(&format!("/devices/{till}")).await;
    assert_eq!(admin.get(&path).await.body["attention"], json!([]));
    assert_eq!(admin.get(&path).await.body["pending"], 0);
    seen(&server, &other, DAY * 2, 0).await;
    assert_eq!(admin.get(&path).await.body["attention"], json!(["offline"]));
    owner
        .patch(&format!("/branches/{branch}"), json!({ "active": false }))
        .await;
    assert_eq!(admin.get(&path).await.body["attention"], json!([]));

    server.pass(DAY * 14);
    assert_eq!(admin.get(&path).await.body["attention"], json!(["late"]));
    assert_eq!(names(&admin, "filter=attention").await.len(), 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_till_that_never_came_counts_from_the_day_it_was_enrolled(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    owner.enrol(&owner.first_branch().await).await;
    let admin = server.admin().await;
    server
        .run("update devices set created_at = '2026-01-01 08:00 UTC'")
        .await;
    server.pass(DAY - Duration::from_secs(1));
    assert!(names(&admin, "filter=attention").await.is_empty());
    server.pass(Duration::from_secs(1));
    assert_eq!(names(&admin, "filter=attention").await.len(), 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn filters_and_overview_follow_the_clock(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    server.admins_stay().await;
    let paid = open(&server, "دفع", "03 000 001").await;
    open(&server, "ما دفع", "03 000 002").await;
    let pay = json!({ "amountCents": 1_000, "months": 1, "note": "" });
    admin.post(&format!("/admin/accounts/{paid}/payments"), pay).await;

    // The paid month begins when the trial ends, so a payment made early loses no day.
    for (days, trial, late) in [
        (0, vec!["ما دفع", "دفع"], vec![]),
        (14, vec![], vec!["ما دفع"]),
        (31, vec![], vec!["ما دفع", "دفع"]),
    ] {
        server.pass(DAY * days);
        assert_eq!(
            names(&admin, "filter=trial").await,
            trial,
            "after {days} more days"
        );
        assert_eq!(names(&admin, "filter=late").await, late, "after {days} more days");
        let overview = admin.get("/admin/overview").await.body;
        assert_eq!(overview["accounts"], 2);
        assert_eq!(
            (&overview["trials"], &overview["late"]),
            (&json!(trial.len()), &json!(late.len()))
        );
    }
    admin
        .get("/admin/accounts?filter=rich")
        .await
        .refused(400, "bad_request");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_overview_counts_what_is_in_use(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let closed = owner.create("/branches", crate::support::branch("مسكّر")).await;
    owner
        .patch(&format!("/branches/{closed}"), json!({ "active": false }))
        .await;
    for ago in [Duration::ZERO, HOUR, HOUR * 5] {
        let (till, _) = owner.enrol(&branch).await;
        seen(&server, &till, ago, 0).await;
    }
    let overview = server.admin().await.get("/admin/overview").await.body;
    assert_eq!(
        overview,
        json!({ "accounts": 1, "branches": 1, "devices": 3, "devicesOnline": 1, "trials": 1, "late": 0,
                "attention": 0, "monthlyCents": 0, "offer": { "used": 0, "limit": 0 } })
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_stopped_account_is_out_and_its_tills_go_on(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let (_, token) = owner.enrol(&owner.first_branch().await).await;
    let path = format!("/admin/accounts/{}", owner.account().await);
    let admin = server.admin().await;

    let stopped = admin.patch(&path, json!({ "active": false })).await;
    assert_eq!((stopped.status, &stopped.body["active"]), (200, &json!(false)));
    owner.get("/me").await.refused(401, "unauthorized");
    server
        .guest()
        .login("03 000 001", &PASSWORD)
        .await
        .refused(403, "forbidden");
    let token = Sha256::digest(&token).into();
    let till = mahalli_store::devices::find(&server.db, &token).await.unwrap();
    assert!(till.is_some());

    admin.patch(&path, json!({ "active": true })).await;
    server.sign_in("03 000 001", &PASSWORD).await;
    admin
        .patch(
            "/admin/accounts/00000000-0000-4000-8000-000000000000",
            json!({ "active": false }),
        )
        .await
        .refused(404, "not_found");
}

/// 1,500 accounts, each with two branches, three people and two tills.
const MANY: &str = "
insert into accounts (name, created_at) select 'shop ' || n, now() - n / 10 * interval '1 minute' from generate_series(1, 1500) n;
insert into subscriptions (account_id, trial_ends)
  select id, '2026-01-01 08:00 UTC'::timestamptz + (right(name, 1)::int - 5) * interval '1 day' from accounts;
insert into branches (account_id, name, area) select id, 'b' || n, '' from accounts, generate_series(1, 2) n;
insert into users (account_id, name, role, phone, password_hash)
  select id, 'u' || n, 'owner', '+9617' || lpad((row_number() over ())::text, 7, '0'), 'x' from accounts, generate_series(1, 3) n;
insert into devices (branch_id, name, number, token_hash) select id, 'd', 1, sha256(id::text::bytea) from branches;
analyze;
";

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn pages_hold_every_account_once_and_come_quickly(db: PgPool) {
    let server = Server::new(db);
    server.run(MANY).await;
    let admin = server.admin().await;
    for (query, expected) in [("filter=late", 900), ("filter=trial", 600), ("limit=200", 1500)] {
        let mut seen = std::collections::BTreeSet::new();
        let mut next = String::new();
        loop {
            let page = admin.get(&format!("/admin/accounts?{query}{next}")).await.body;
            for account in page["items"].as_array().unwrap() {
                assert!(seen.insert(account["id"].to_string()), "{query}: twice");
            }
            let Some(cursor) = page["next"].as_str() else {
                break;
            };
            next = format!("&cursor={cursor}");
        }
        assert_eq!(seen.len(), expected, "{query}");
    }
    for path in [
        "/admin/overview",
        "/admin/accounts?filter=attention",
        "/admin/accounts?q=shop",
    ] {
        let mut best = Duration::MAX;
        for _ in 0..5 {
            let start = Instant::now();
            assert_eq!(admin.get(path).await.status, 200);
            best = best.min(start.elapsed());
        }
        println!("{path}: {best:?}");
        assert!(best < Duration::from_millis(250), "{path} took {best:?}");
    }
    for bad in ["cursor=x", "limit=0", "limit=201", "q=%00"] {
        admin
            .get(&format!("/admin/accounts?{bad}"))
            .await
            .refused(400, "bad_request");
    }
}
