//! Runs the built `mahalli demo` against a real database, and looks at the shop as its owner.
#![allow(clippy::unwrap_used, clippy::expect_used, clippy::panic)] // helpers outside #[test] count as code

use std::env;
use std::net::SocketAddr;
use std::process::{Command, Output, Stdio};

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ConnectInfo;
use axum::http::Request;
use mahalli_api::{AppState, Clock};
use serde_json::{Value, json};
use sqlx::PgPool;
use tower::ServiceExt;

/// Not a password of anything: it lives as long as one test.
const PASSWORD: &str = "only-for-this-test";

fn demo(db: &PgPool, args: &[&str], password: &str) -> Output {
    let options = db.connect_options();
    let url = env::var("DATABASE_URL").unwrap();
    let (server, _) = url.rsplit_once('/').unwrap();
    let mut command = Command::new(env!("CARGO_BIN_EXE_mahalli"));
    command.arg("demo").args(args);
    command.env(
        "DATABASE_URL",
        format!("{server}/{}", options.get_database().unwrap()),
    );
    command.env("MAHALLI_DEMO_PASSWORD", password);
    command.stdin(Stdio::null()).output().unwrap()
}

fn text(bytes: &[u8]) -> String {
    String::from_utf8(bytes.to_vec()).unwrap()
}

/// What stands after this label in what the command printed.
fn printed(output: &Output, label: &str) -> String {
    let said = text(&output.stdout);
    let line = said.lines().find_map(|l| l.trim().strip_prefix(label));
    line.unwrap_or_else(|| panic!("no {label} in {output:?}"))
        .trim()
        .to_owned()
}

struct Portal {
    app: Router,
    cookie: String,
}

impl Portal {
    async fn sign_in(db: &PgPool, phone: &str, password: &str) -> Self {
        let app = mahalli_api::app(AppState {
            db: db.clone(),
            clock: Clock::system(),
            behind_proxy: false,
            whatsapp: None,
        });
        let request = Request::post("/api/v1/login")
            .header("content-type", "application/json")
            .header("x-mahalli", "1")
            .extension(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 1))))
            .body(Body::from(
                json!({ "phone": phone, "password": password }).to_string(),
            ))
            .unwrap();
        let reply = app.clone().oneshot(request).await.unwrap();
        assert_eq!(reply.status(), 200);
        let cookie = reply.headers()["set-cookie"].to_str().unwrap();
        let cookie = cookie.split(';').next().unwrap().to_owned();
        Self { app, cookie }
    }

    async fn get(&self, path: &str) -> Value {
        let request = Request::get(format!("/api/v1{path}"))
            .header("cookie", &self.cookie)
            .body(Body::empty())
            .unwrap();
        let reply = self.app.clone().oneshot(request).await.unwrap();
        assert_eq!(reply.status(), 200, "{path}");
        serde_json::from_slice(&to_bytes(reply.into_body(), usize::MAX).await.unwrap()).unwrap()
    }
}

async fn count(db: &PgPool, sql: &'static str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(db).await.unwrap()
}

/// 30 days that are over, by the clock of the shop.
async fn month(db: &PgPool) -> (String, String) {
    sqlx::query_as(
        "select (today - 30)::text, (today - 1)::text from (select (now() at time zone 'Asia/Beirut')::date) d (today)",
    )
    .fetch_one(db)
    .await
    .unwrap()
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_demo_is_a_shop_with_a_month_of_sales(db: PgPool) {
    let made = demo(&db, &[], PASSWORD);
    assert!(made.status.success(), "{made:?}");
    let owner = Portal::sign_in(&db, &printed(&made, "Phone:"), PASSWORD).await;

    assert_eq!(owner.get("/branches").await.as_array().unwrap().len(), 2);
    let people = owner.get("/users").await;
    let roles: Vec<_> = people.as_array().unwrap().iter().map(|u| &u["role"]).collect();
    assert_eq!(roles, ["owner", "manager", "cashier", "cashier"]);
    assert!(people.as_array().unwrap().iter().all(|u| u["hasPin"] == true));

    let (from, to) = month(&db).await;
    let sums = owner.get(&format!("/reports/summary?from={from}&to={to}")).await;
    for day in sums["days"].as_array().unwrap() {
        assert!(day["sales"].as_i64().unwrap() > 0, "{day}");
    }
    for part in ["pay", "branches", "users"] {
        let all = sums[part].as_array().unwrap();
        assert!(all.iter().all(|p| p["sales"].as_i64().unwrap() > 0), "{part}");
        assert!(all.len() >= 2, "{part}");
    }
    let profit = sums["profit"].as_i64().unwrap();
    let sales = sums["sales"].as_i64().unwrap();
    assert!((10..40).contains(&(profit * 100 / sales)), "{profit} of {sales}");
    assert!(sums["spent"].as_i64().unwrap() > 0);
    assert!(sums["taken"]["u"].as_i64().unwrap() > 0);
    assert!(sums["taken"]["l"].as_i64().unwrap() > 0);

    let counts = &owner.get("/reports/attention").await["counts"];
    for kind in ["short_drawer", "low_stock", "debt"] {
        assert!(counts[kind].as_i64().unwrap() > 0, "{kind}: {counts}");
    }
    assert_eq!(count(&db, "select count(*) from items where stock < 0").await, 0);
}

/// Rebuilding from the events changes nothing, and no event was refused or came from outside a till.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_sales_of_the_demo_are_events_of_its_tills(db: PgPool) {
    assert!(demo(&db, &[], PASSWORD).status.success());
    let sales = count(&db, "select count(*) from sales").await;
    assert!(sales > 1_000, "{sales}");
    let sold = "select count(*) from events where type = 'sold' and device_id is not null";
    assert_eq!(count(&db, sold).await, sales);
    let tills = "select count(distinct device_id) from events where type = 'sold'";
    assert_eq!(count(&db, tills).await, 2);
    assert_eq!(
        count(&db, "select count(*) from events where at > now()").await,
        0
    );
    let closed = "select count(distinct day) from shifts";
    assert!(count(&db, closed).await >= 29);
}

/// It sells in lira every day, so they must also go out: for bills, expenses, and home with the owner.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_drawer_of_the_demo_does_not_pile_up_lira(db: PgPool) {
    assert!(demo(&db, &[], PASSWORD).status.success());
    let most = count(&db, "select max(counted_l) from shifts").await;
    let of_a_day =
        "select max(l)::bigint from (select sum(paid_l - back_l) l from sales group by branch_id, day) d";
    let of_a_day = count(&db, of_a_day).await;
    // the change that stays overnight, and at most a day or two that no bill took
    assert!(most < 3_000_000 + 2 * of_a_day, "{most}, a day: {of_a_day}");
    for paid_in_lira in ["debtPaid", "spent", "supplierPaid"] {
        let sql = "select count(*) from events where (body->'notes'->>'paidL')::bigint > 0 and type = '";
        let sql = sqlx::AssertSqlSafe(format!("{sql}{paid_in_lira}'"));
        let some: i64 = sqlx::query_scalar(sql).fetch_one(&db).await.unwrap();
        assert!(some > 0, "{paid_in_lira}");
    }
    assert_eq!(
        count(&db, "select count(*) from events where type = 'debtBefore'").await,
        2
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_demo_is_made_once_and_with_the_password_that_was_given(db: PgPool) {
    let made = demo(&db, &[], PASSWORD);
    assert!(made.status.success(), "{made:?}");
    assert!(!format!("{made:?}").contains(PASSWORD), "it is never printed");
    Portal::sign_in(&db, &printed(&made, "Phone:"), PASSWORD).await;

    let events = "select count(*) from events";
    let before = count(&db, events).await;
    for args in [&[][..], &["--beside-others"]] {
        let again = demo(&db, args, PASSWORD);
        assert!(!again.status.success(), "{args:?}");
        assert!(text(&again.stderr).contains("already"), "{again:?}");
    }
    assert_eq!(count(&db, events).await, before);
    assert_eq!(count(&db, "select count(*) from accounts").await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_demo_keeps_away_from_other_accounts_unless_told(db: PgPool) {
    let shop = "with a as (insert into accounts (name) values ('a real shop') returning id)
                insert into subscriptions (account_id, trial_ends) select id, now() from a";
    sqlx::query(shop).execute(&db).await.unwrap();
    let refused = demo(&db, &[], PASSWORD);
    assert!(!refused.status.success());
    assert!(text(&refused.stderr).contains("--beside-others"), "{refused:?}");
    assert_eq!(count(&db, "select count(*) from accounts").await, 1);

    let short = demo(&db, &["--beside-others"], "short");
    assert!(!short.status.success(), "the password rules hold here too");
    assert!(text(&short.stderr).contains("no demo was made"), "{short:?}");
    let wrong = demo(&db, &["--force"], PASSWORD);
    assert!(text(&wrong.stderr).contains("usage"), "{wrong:?}");
    assert_eq!(count(&db, "select count(*) from accounts").await, 1);

    assert!(demo(&db, &["--beside-others"], PASSWORD).status.success());
    assert_eq!(count(&db, "select count(*) from accounts").await, 2);
}

/// Someone may run it with the address of a real database at hand, which an older release still works on.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_database_that_is_refused_is_not_even_migrated(db: PgPool) {
    let older = "insert into accounts (name) values ('a real shop');
                 alter table subscriptions drop paid_day;
                 drop index accounts_newest;
                 delete from _sqlx_migrations where version = 1401";
    sqlx::raw_sql(older).execute(&db).await.unwrap();
    let refused = demo(&db, &[], PASSWORD);
    assert!(text(&refused.stderr).contains("--beside-others"), "{refused:?}");
    let newer = "select count(*) from _sqlx_migrations where version = 1401";
    assert_eq!(count(&db, newer).await, 0);
}

/// An account cannot be deleted, so half a demo would stay beside the real ones for good.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_phone_that_is_taken_stops_the_demo_before_it_begins(db: PgPool) {
    let shop = "with a as (insert into accounts (name) values ('a real shop') returning id)
                insert into users (account_id, name, role, phone, password_hash, active)
                select id, 'someone', 'manager', '+9613000101', 'x', false from a";
    sqlx::query(shop).execute(&db).await.unwrap();
    let refused = demo(&db, &["--beside-others"], PASSWORD);
    assert!(text(&refused.stderr).contains("+9613000101"), "{refused:?}");
    assert_eq!(count(&db, "select count(*) from accounts").await, 1);
}
