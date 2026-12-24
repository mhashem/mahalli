use std::time::Duration;

use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{NEXT, PASSWORD, Server, WRONG, cashier, manager, signup};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn signup_opens_the_account_its_first_branch_and_the_trial(db: PgPool) {
    let server = Server::new(db);
    let reply = server.guest().post("/signup", signup("03 000 001")).await;

    assert_eq!(reply.status, 201);
    let me = &reply.body;
    assert_eq!(me["user"]["name"], "سامي");
    assert_eq!(me["user"]["role"], "owner");
    assert_eq!(me["account"]["name"], "دكان الحي");
    let trial_ends = server.now_ms() + i64::try_from(DAY.as_millis()).unwrap() * 14;
    assert_eq!(
        me["subscription"],
        json!({ "status": "trial", "until": trial_ends })
    );
    let branch = &me["branches"][0];
    assert_eq!(
        *branch,
        json!({
            "id": branch["id"], "name": "الفرع الأول", "area": "صيدا", "active": true,
            "timezone": "Asia/Beirut", "devices": 0, "lastSeenAt": null,
        })
    );
    assert_eq!(server.guest().with_cookie(&reply).get("/me").await.body, *me);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_first_event_of_a_branch_says_its_rate_and_opening_drawer(db: PgPool) {
    let server = Server::new(db);
    let me = server.owner("03 000 001").await.get("/me").await.body;

    let (branch, seq, by, at, body): (String, i64, String, i64, Value) = sqlx::query_as(
        "select branch_id::text, seq, by_user::text, (extract(epoch from at) * 1000)::bigint, body from events",
    )
    .fetch_one(&server.db)
    .await
    .unwrap();
    assert_eq!(
        (branch, seq),
        (me["branches"][0]["id"].as_str().unwrap().to_owned(), 1)
    );
    assert_eq!(
        (by, at),
        (me["user"]["id"].as_str().unwrap().to_owned(), server.now_ms())
    );
    assert_eq!(
        body,
        json!({ "type": "branchOpened", "name": "الفرع الأول", "rate": 89_500, "openU": 5_000, "openL": 2_000_000 })
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_session_cookie_is_out_of_reach_of_scripts_and_other_sites(db: PgPool) {
    let server = Server::new(db);
    let reply = server.guest().post("/signup", signup("03 000 001")).await;
    let cookie = reply.headers["set-cookie"].to_str().unwrap();
    for part in [
        "HttpOnly",
        "Secure",
        "SameSite=Strict",
        "Path=/",
        "Max-Age=2592000",
    ] {
        assert!(cookie.contains(part), "{part} is missing");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn signup_refuses_what_it_cannot_use_and_leaves_nothing_behind(db: PgPool) {
    let server = Server::new(db);
    for (pointer, bad) in [
        ("/account", json!("  ")),
        ("/account", json!("a\u{0}b")),
        ("/name", json!("x".repeat(81))),
        ("/phone", json!("12")),
        ("/password", json!("short")),
        ("/password", json!("x".repeat(129))),
        ("/branch/name", json!("")),
        ("/branch/rate", json!(0)),
        ("/branch/rate", json!(89_500.5)),
        ("/branch/openU", json!(-1)),
        ("/branch/openU", json!(100_000_001)),
        ("/branch/rate", json!(10_000_001)),
        ("/branch/openL", json!(1_000_000_000_001_i64)),
        ("/branch/openL", json!(-1)),
        ("/branch/openL", json!(i64::MAX)),
    ] {
        let mut body = signup("03 000 001");
        *body.pointer_mut(pointer).unwrap() = bad;
        server
            .guest()
            .post("/signup", body)
            .await
            .refused(400, "bad_request");
    }
    assert_eq!(server.count("select count(*) from accounts").await, 0);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn one_phone_opens_one_account_however_it_is_typed(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    server
        .guest()
        .post("/signup", signup("+961 3 000001"))
        .await
        .refused(409, "conflict");
    assert_eq!(server.count("select count(*) from accounts").await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn login_knows_the_phone_in_every_form(db: PgPool) {
    let server = Server::new(db);
    let me = server.owner("03 123 456").await.get("/me").await.body;
    for typed in ["03 123 456", "+961 3 123456", "009613123456", "٠٣ ١٢٣ ٤٥٦"] {
        let reply = server.guest().login(typed, &PASSWORD).await;
        assert_eq!((reply.status, &reply.body), (200, &me), "{typed}");
        assert_eq!(server.guest().with_cookie(&reply).get("/me").await.status, 200);
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn login_does_not_say_whether_the_phone_exists(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let wrong = server.guest().login("03 000 001", &WRONG).await;
    let unknown = server.guest().login("03 000 002", &WRONG).await;
    wrong.refused(401, "unauthorized");
    assert_eq!((wrong.status, wrong.body), (unknown.status, unknown.body));
    server
        .guest()
        .login("12", &PASSWORD)
        .await
        .refused(400, "bad_request");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_cashier_cannot_open_the_portal(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut body = cashier(&[&owner.first_branch().await]);
    body["phone"] = json!("03 000 002");
    let pin = body["pin"].as_str().unwrap().to_owned();
    owner.create("/users", body).await;
    server
        .guest()
        .login("03 000 002", &pin)
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn logout_ends_this_session_only(db: PgPool) {
    let server = Server::new(db);
    let here = server.owner("03 000 001").await;
    let elsewhere = server.sign_in("03 000 001", &PASSWORD).await;

    let reply = here.post("/logout", json!({})).await;
    assert_eq!(reply.status, 204);
    assert!(
        reply.headers["set-cookie"]
            .to_str()
            .unwrap()
            .contains("Max-Age=0")
    );
    here.get("/me").await.refused(401, "unauthorized");
    assert_eq!(elsewhere.get("/me").await.status, 200);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_session_ends_after_thirty_days(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    server.pass(DAY * 30 - Duration::from_secs(1));
    assert_eq!(owner.get("/me").await.status, 200);
    server.pass(Duration::from_secs(1));
    owner.get("/me").await.refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_subscription_runs_from_trial_to_active_to_late(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    sqlx::query("update subscriptions set paid_until = trial_ends + interval '1 day'")
        .execute(&server.db)
        .await
        .unwrap();
    for status in ["trial", "active", "late"] {
        assert_eq!(owner.get("/me").await.body["subscription"]["status"], status);
        server.pass(if status == "trial" { DAY * 14 } else { DAY });
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_new_password_ends_the_other_sessions(db: PgPool) {
    let server = Server::new(db);
    let here = server.owner("03 000 001").await;
    let elsewhere = server.sign_in("03 000 001", &PASSWORD).await;

    let next: &str = &NEXT;
    let reply = here
        .post("/me/password", json!({ "current": *PASSWORD, "next": next }))
        .await;
    assert_eq!(reply.status, 204);
    assert_eq!(here.get("/me").await.status, 200);
    elsewhere.get("/me").await.refused(401, "unauthorized");
    server
        .guest()
        .login("03 000 001", &PASSWORD)
        .await
        .refused(401, "unauthorized");
    server.sign_in("03 000 001", next).await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_new_password_needs_the_current_one(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let change = |current: &str, next: &str| json!({ "current": current, "next": next });
    owner
        .post("/me/password", change(&WRONG, &NEXT))
        .await
        .refused(403, "forbidden");
    owner
        .post("/me/password", change(&PASSWORD, "short"))
        .await
        .refused(400, "bad_request");
    server.sign_in("03 000 001", &PASSWORD).await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_stopped_account_cannot_sign_in(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    sqlx::query("update accounts set active = false")
        .execute(&server.db)
        .await
        .unwrap();

    owner.get("/me").await.refused(401, "unauthorized");
    server
        .guest()
        .login("03 000 001", &PASSWORD)
        .await
        .refused(403, "forbidden");
    server
        .guest()
        .login("03 000 001", &WRONG)
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn me_shows_a_manager_only_the_given_branches(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let given = owner
        .create("/branches", crate::support::branch("الفرع الثاني"))
        .await;
    owner.create("/users", manager("03 000 002", &[&given])).await;

    let me = server
        .sign_in("03 000 002", &PASSWORD)
        .await
        .get("/me")
        .await
        .body;
    assert_eq!(me["user"]["role"], "manager");
    assert_eq!(me["branches"].as_array().unwrap().len(), 1);
    assert_eq!(me["branches"][0]["id"], given);
    assert_eq!(
        owner.get("/me").await.body["branches"].as_array().unwrap().len(),
        2
    );
}
