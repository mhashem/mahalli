use std::time::Duration;

use futures::future::join_all;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{Client, Server, branch, cashier};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

fn plan() -> Value {
    json!({ "name": "عادي", "baseCents": 1_000, "perBranchCents": 500, "perUserCents": 150 })
}

fn payment(months: i64) -> Value {
    json!({ "amountCents": 1_650, "months": months, "note": "كاش" })
}

/// The admin's page of one account.
struct Account<'a> {
    admin: &'a Client<'a>,
    path: String,
}

impl<'a> Account<'a> {
    async fn of(admin: &'a Client<'a>, owner: &Client<'_>) -> Self {
        let path = format!("/admin/accounts/{}", owner.account().await);
        Self { admin, path }
    }

    async fn subscription(&self) -> Value {
        self.admin.get(&self.path).await.body["subscription"].clone()
    }

    async fn change(&self, body: Value) -> Value {
        let reply = self
            .admin
            .patch(&format!("{}/subscription", self.path), body)
            .await;
        assert_eq!(reply.status, 200, "{}", reply.body);
        reply.body["subscription"].clone()
    }

    async fn pay(&self, body: Value) -> Value {
        let reply = self.admin.post(&format!("{}/payments", self.path), body).await;
        assert_eq!(reply.status, 201, "{}", reply.body);
        reply.body["subscription"].clone()
    }

    async fn payments(&self) -> Value {
        self.admin.get(&format!("{}/payments", self.path)).await.body
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_amount_follows_branches_and_users_at_once(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let account = Account::of(&admin, &owner).await;
    let plan = admin.create("/admin/plans", plan()).await;
    let monthly = async || account.subscription().await["monthlyCents"].clone();

    assert_eq!(monthly().await, Value::Null, "no plan");
    account.change(json!({ "planId": plan })).await;
    assert_eq!(monthly().await, 1_650);

    let second = owner.create("/branches", branch("تاني")).await;
    assert_eq!(monthly().await, 2_150);
    let user = owner.create("/users", cashier(&[&second])).await;
    assert_eq!(monthly().await, 2_300);
    owner
        .patch(&format!("/users/{user}"), json!({ "active": false }))
        .await;
    assert_eq!(monthly().await, 2_150);
    owner
        .patch(&format!("/branches/{second}"), json!({ "active": false }))
        .await;
    assert_eq!(monthly().await, 1_650);
    let raised = json!({ "baseCents": 2_000 });
    admin.patch(&format!("/admin/plans/{plan}"), raised).await;
    assert_eq!(monthly().await, 2_650);
}

/// One branch and one user everywhere, so the amount is base + 500 + 150 before the discount.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_amount_over_plans_and_discounts(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    let day = i64::try_from(DAY.as_millis()).unwrap();
    let mut sum = 0;
    for (n, (name, base, discount, cents)) in [
        ("no plan", None, None, None),
        ("no plan but a discount", None, Some((50, day)), None),
        ("full price", Some(1_000), None, Some(1_650)),
        ("half off", Some(1_000), Some((50, day)), Some(825)),
        (
            "a discount that ends now",
            Some(1_000),
            Some((50, 0)),
            Some(1_650),
        ),
        ("its last millisecond", Some(1_000), Some((50, 1)), Some(825)),
        ("a half cent goes up", Some(1_001), Some((50, day)), Some(826)),
        ("less goes down", Some(1_003), Some((20, day)), Some(1_322)),
        ("all off", Some(1_000), Some((100, day)), Some(0)),
        ("nothing off", Some(1_000), Some((0, day)), Some(1_650)),
    ]
    .into_iter()
    .enumerate()
    {
        let owner = server.owner(&format!("03 000 1{n:02}")).await;
        let account = Account::of(&admin, &owner).await;
        if let Some(base) = base {
            let mut body = plan();
            body["baseCents"] = json!(base);
            let plan = admin.create("/admin/plans", body).await;
            account.change(json!({ "planId": plan })).await;
        }
        if let Some((pct, after)) = discount {
            let until = server.now_ms() + after;
            account
                .change(json!({ "discountPct": pct, "discountUntil": until }))
                .await;
        }
        assert_eq!(
            account.subscription().await["monthlyCents"],
            json!(cents),
            "{name}"
        );
        sum += cents.unwrap_or(0);
        let expected = &admin.get("/admin/overview").await.body["monthlyCents"];
        assert_eq!(*expected, sum, "the total after {name}");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_subscription_changes_only_what_is_sent(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let account = Account::of(&admin, &owner).await;
    let path = format!("{}/subscription", account.path);
    let until = server.now_ms() + 1_000;

    let half = json!({ "discountPct": 50 });
    admin.patch(&path, half.clone()).await.refused(400, "bad_request");
    for pct in [-1, 101] {
        let body = json!({ "discountPct": pct, "discountUntil": until });
        admin.patch(&path, body).await.refused(400, "bad_request");
    }
    for until in [-1, -300_000_000_000_000, i64::MAX] {
        let body = json!({ "discountPct": 50, "discountUntil": until });
        admin.patch(&path, body).await.refused(400, "bad_request");
    }
    let nowhere = json!({ "planId": "00000000-0000-4000-8000-000000000000" });
    admin.patch(&path, nowhere).await.refused(404, "not_found");

    let id = admin.create("/admin/plans", plan()).await;
    account.change(json!({ "planId": id })).await;
    let changed = account
        .change(json!({ "discountPct": 20, "discountUntil": until }))
        .await;
    assert_eq!(changed["plan"], json!({ "id": id, "name": "عادي" }));
    assert_eq!(changed["discount"], json!({ "pct": 20, "until": until }));
    let changed = account.change(half).await;
    assert_eq!(changed["discount"], json!({ "pct": 50, "until": until }));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn plans_are_added_changed_and_retired(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let account = Account::of(&admin, &owner).await;
    let id = admin.create("/admin/plans", plan()).await;
    let mut expected = plan();
    expected["id"] = json!(id);
    expected["active"] = json!(true);
    assert_eq!(admin.get("/admin/plans").await.body, json!([expected]));

    let path = format!("/admin/plans/{id}");
    for (field, bad) in [
        ("name", json!(" ")),
        ("baseCents", json!(-1)),
        ("perUserCents", json!(1.5)),
        ("perBranchCents", json!(100_000_001)),
    ] {
        let mut body = plan();
        body[field] = bad.clone();
        admin.post("/admin/plans", body).await.refused(400, "bad_request");
        admin
            .patch(&path, json!({ field: bad }))
            .await
            .refused(400, "bad_request");
    }

    account.change(json!({ "planId": id })).await;
    let retired = admin.patch(&path, json!({ "active": false })).await.body;
    expected["active"] = json!(false);
    assert_eq!(retired, expected);
    // Who has it keeps it, and nobody else gets it.
    assert_eq!(account.change(json!({ "planId": id })).await["plan"]["id"], id);
    let other = server.owner("03 000 002").await;
    let path = format!("/admin/accounts/{}/subscription", other.account().await);
    admin
        .patch(&path, json!({ "planId": id }))
        .await
        .refused(409, "conflict");
}

/// The trial is 14 days from 1 January 08:00.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn payments_carry_the_status_from_trial_to_active_to_late(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    server.admins_stay().await;
    let account = Account::of(&admin, &owner).await;
    let stands = async || {
        let s = account.subscription().await;
        (
            s["status"].as_str().unwrap().to_owned(),
            s["until"].as_i64().unwrap(),
        )
    };
    let start = server.now_ms();
    let day = |n: i64| start + n * 24 * 60 * 60 * 1_000;

    account.pay(payment(1)).await;
    assert_eq!(stands().await, ("trial".into(), day(14)), "paid early");
    server.pass(DAY * 14);
    assert_eq!(stands().await, ("active".into(), day(14 + 31)));
    account.pay(payment(2)).await;
    assert_eq!(stands().await, ("active".into(), day(14 + 31 + 28 + 31)));
    server.pass(DAY * 90);
    assert_eq!(stands().await, ("late".into(), day(104)));
    server.pass(DAY * 16);
    // Months nobody paid for are not owed: a late account goes on from today, 1 May.
    account.pay(payment(1)).await;
    assert_eq!(stands().await, ("active".into(), day(120 + 31)));

    let payments = account.payments().await;
    let months: Vec<_> = payments
        .as_array()
        .unwrap()
        .iter()
        .map(|p| &p["months"])
        .collect();
    assert_eq!(months, [1, 2, 1]);
    assert_eq!(
        payments[0],
        json!({ "id": payments[0]["id"], "amountCents": 1_650, "months": 1, "note": "كاش",
                "at": day(120), "paidUntil": day(151), "by": "نور" })
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_payment_sent_again_counts_once(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let account = Account::of(&admin, &owner).await;
    let mut body = payment(1);
    body["id"] = json!("00000000-0000-4000-8000-000000000001");
    let answers = join_all((0..5).map(|_| account.pay(body.clone()))).await;
    assert!(answers.iter().all(|a| *a == answers[0]), "{answers:?}");
    assert_eq!(account.payments().await.as_array().unwrap().len(), 1);

    let other = server.owner("03 000 002").await;
    let path = format!("/admin/accounts/{}/payments", other.account().await);
    admin.post(&path, body).await.refused(404, "not_found");
}

const WAITING: &str =
    "select count(*) from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'";

/// Each has its own id. They add up, and only one of them is the first.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn payments_of_one_account_at_once_add_up_and_take_one_place(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    server.run(OFFER_OF_100).await;
    let account = Account::of(&admin, &owner).await;
    // Held until two payments wait for it, so that they really meet.
    let mut held = server.db.begin().await.unwrap();
    sqlx::query("select from subscriptions for update")
        .execute(&mut *held)
        .await
        .unwrap();
    let let_go = async {
        while server.count(WAITING).await < 2 {
            tokio::task::yield_now().await;
        }
        held.commit().await.unwrap();
    };
    futures::join!(join_all((0..3).map(|_| account.pay(payment(1)))), let_go);
    // Three months from the end of the trial, 15 January.
    let until = server.now_ms() + (14 + 31 + 28 + 31) * 24 * 60 * 60 * 1_000;
    assert_eq!(account.payments().await[0]["paidUntil"], until);
    assert_eq!(admin.get("/admin/overview").await.body["offer"]["used"], 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_payment_that_makes_no_sense_is_refused(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let admin = server.admin().await;
    let path = format!("/admin/accounts/{}/payments", owner.account().await);
    for (field, bad) in [
        ("amountCents", json!(-1)),
        ("amountCents", json!(9.5)),
        ("months", json!(0)),
        ("months", json!(61)),
        ("note", json!("x".repeat(81))),
    ] {
        let mut body = payment(1);
        body[field] = bad;
        admin.post(&path, body).await.refused(400, "bad_request");
    }
    let nowhere = "/admin/accounts/00000000-0000-4000-8000-000000000000/payments";
    admin.post(nowhere, payment(1)).await.refused(404, "not_found");
    admin.get(nowhere).await.refused(404, "not_found");
    assert_eq!(server.count("select count(*) from payments").await, 0);
}

const OFFER_OF_100: &str = "update launch_offer set places = 100, discount_pct = 50, months = 3";

/// 200 accounts that never paid.
const CROWD: &str = "
insert into accounts (name) select 'shop ' || n from generate_series(1, 200) n;
insert into subscriptions (account_id, trial_ends) select id, '2026-01-15 08:00 UTC' from accounts;
";

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn two_hundred_first_payments_at_once_fill_a_hundred_places(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    server.run(OFFER_OF_100).await;
    server.run(CROWD).await;
    let ids: Vec<String> = sqlx::query_scalar("select id::text from accounts")
        .fetch_all(&server.db)
        .await
        .unwrap();
    let paid = join_all(ids.iter().map(async |id| {
        let path = format!("/admin/accounts/{id}/payments");
        admin.post(&path, payment(1)).await
    }))
    .await;

    assert!(paid.iter().all(|r| r.status == 201));
    let discounted = paid
        .iter()
        .filter(|r| r.body["subscription"]["discount"]["pct"] == 50);
    assert_eq!(discounted.count(), 100);
    assert_eq!(
        admin.get("/admin/overview").await.body["offer"],
        json!({ "used": 100, "limit": 100 })
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_offer_is_for_the_first_payment_only(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    let early = server.owner("03 000 001").await;
    let account = Account::of(&admin, &early).await;
    account.pay(payment(1)).await;
    server.run(OFFER_OF_100).await;
    assert_eq!(
        account.pay(payment(1)).await["discount"],
        Value::Null,
        "it had paid before"
    );

    let agreed = server.owner("03 000 002").await;
    let account = Account::of(&admin, &agreed).await;
    let own = json!({ "discountPct": 80, "discountUntil": server.now_ms() + 1 });
    account.change(own).await;
    assert_eq!(
        account.pay(payment(1)).await["discount"]["pct"],
        80,
        "a discount agreed with us stays"
    );
    assert_eq!(admin.get("/admin/overview").await.body["offer"]["used"], 0);

    let new = server.owner("03 000 003").await;
    let discount = Account::of(&admin, &new).await.pay(payment(1)).await["discount"].clone();
    // Three months from the end of the trial, 15 January.
    let until = server.now_ms() + (14 + 31 + 28 + 31) * 24 * 60 * 60 * 1_000;
    assert_eq!(discount, json!({ "pct": 50, "until": until }));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_admin_sets_the_launch_offer(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    let nothing = json!({ "used": 0, "limit": 0, "discountPct": 0, "months": 0 });
    assert_eq!(admin.get("/admin/offer").await.body, nothing);

    let offer = json!({ "limit": 2, "discountPct": 50, "months": 3 });
    let set = admin.patch("/admin/offer", offer.clone()).await;
    let expected = json!({ "used": 0, "limit": 2, "discountPct": 50, "months": 3 });
    assert_eq!((set.status, &set.body), (200, &expected));
    let written = &admin.get("/admin/audit?limit=1").await.body["items"][0];
    assert_eq!(written["action"], "offer_changed");
    assert_eq!(written["details"], offer);

    for phone in ["03 000 001", "03 000 002"] {
        let owner = server.owner(phone).await;
        let paid = Account::of(&admin, &owner).await.pay(payment(1)).await;
        assert_eq!(paid["discount"]["pct"], 50);
    }
    // What is left out stays, and what was given is not taken back.
    let fewer = admin.patch("/admin/offer", json!({ "limit": 1 })).await;
    fewer.refused(409, "conflict");
    let more = admin.patch("/admin/offer", json!({ "limit": 3 })).await.body;
    assert_eq!(
        more,
        json!({ "used": 2, "limit": 3, "discountPct": 50, "months": 3 })
    );
    for wrong in [
        json!({ "limit": -1 }),
        json!({ "limit": 1_000_001 }),
        json!({ "discountPct": 101 }),
        json!({ "months": 0 }),
        json!({ "months": 61 }),
    ] {
        admin
            .patch("/admin/offer", wrong)
            .await
            .refused(400, "bad_request");
    }
}

/// Pays for `months`, one after the other, and gives the end of the last of them.
async fn paid_until(account: &Account<'_>, months: &[i64]) -> i64 {
    for &n in months {
        account.pay(payment(n)).await;
    }
    account.payments().await[0]["paidUntil"].as_i64().unwrap()
}

/// The trials end on 31 January, and February has no such day.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn month_by_month_ends_on_the_day_of_all_at_once(db: PgPool) {
    let server = Server::new(db);
    server.pass(DAY * 16);
    let admin = server.admin().await;
    server.admins_stay().await;
    let end = server.now_ms() + 14 * 24 * 60 * 60 * 1_000;
    let days = |n: i64| end + n * 24 * 60 * 60 * 1_000;
    for (n, months, expected) in [
        (1, vec![3], days(28 + 31 + 30)),
        (2, vec![1, 1, 1], days(28 + 31 + 30)),
        (3, vec![1, 2], days(28 + 31 + 30)),
        (4, vec![1, 1], days(28 + 31)),
        (5, vec![1; 12], days(365)),
    ] {
        let owner = server.owner(&format!("03 000 00{n}")).await;
        let account = Account::of(&admin, &owner).await;
        assert_eq!(paid_until(&account, &months).await, expected, "{months:?}");
    }
}

/// After a gap the months begin on the day of the new payment, and that day holds from then on.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_late_account_starts_on_a_new_day_of_the_month(db: PgPool) {
    let server = Server::new(db);
    server.pass(DAY * 16);
    let admin = server.admin().await;
    server.admins_stay().await;
    let owner = server.owner("03 000 001").await;
    let account = Account::of(&admin, &owner).await;
    paid_until(&account, &[1]).await;
    // From 17 January to 10 March; what was paid ended on 28 February.
    server.pass(DAY * 52);
    let until = paid_until(&account, &[1, 1]).await;
    assert_eq!(until, server.now_ms() + (31 + 30) * 24 * 60 * 60 * 1_000);
}
