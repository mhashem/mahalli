//! What happens while PostgreSQL is away.
use std::time::{Duration, Instant};

use serde_json::Value;
use sqlx::PgPool;

use crate::network::Cable;
use crate::support::{Mahalli, Settings, hold_up_logins, wait_for_blocked, web_files};

/// Any call that needs the database.
const NEEDS_DATABASE: &str = "/api/v1/me";

async fn ask(server: &Mahalli) -> reqwest::Response {
    let request = server.request("GET", NEEDS_DATABASE);
    request
        .header("cookie", "mahalli_session=any")
        .send()
        .await
        .unwrap()
}

async fn answers_503_quickly(server: &Mahalli) {
    let start = Instant::now();
    let reply = ask(server).await;
    assert_eq!(reply.status(), 503);
    assert!(reply.headers().contains_key("retry-after"));
    let body: Value = reply.json().await.unwrap();
    assert_eq!(body["error"]["code"], "unavailable");
    assert!(!body["error"]["message"].as_str().unwrap().is_empty());
    assert!(start.elapsed() < Duration::from_secs(5), "{:?}", start.elapsed());
}

async fn is_away_and_says_so(server: &Mahalli) {
    // The first call comes before anyone noticed.
    answers_503_quickly(server).await;
    server.wait_until(503, "/readyz").await;
    assert_eq!(server.get_internal("/readyz").await.status(), 503);
    needs_no_database(server, "/healthz").await;
    needs_no_database(server, "/").await;
    refuses_at_once(server).await;
}

async fn needs_no_database(server: &Mahalli, path: &str) {
    assert_eq!(server.get(path).await.status(), 200, "{path}");
}

async fn refuses_at_once(server: &Mahalli) {
    let start = Instant::now();
    for _ in 0..20 {
        answers_503_quickly(server).await;
    }
    assert!(start.elapsed() < Duration::from_secs(2), "{:?}", start.elapsed());
}

async fn is_back(server: &Mahalli) {
    server.wait_until(200, "/readyz").await;
    assert_eq!(ask(server).await.status(), 401);
}

#[sqlx::test(migrations = false)]
async fn when_the_database_stops_it_says_so_and_recovers_alone(db: PgPool) {
    let mut cable = Cable::plugged_in(&db);
    let web = web_files();
    let settings = Settings::new(&cable.url()).set("WEB_DIR", web.path().to_str().unwrap());
    let server = settings.start_ready().await;
    assert_eq!(ask(&server).await.status(), 401);

    cable.pull().await;
    is_away_and_says_so(&server).await;
    cable.plug_in();
    is_back(&server).await;
}

#[sqlx::test(migrations = false)]
async fn a_database_that_hangs_counts_as_away(db: PgPool) {
    let cable = Cable::plugged_in(&db);
    let web = web_files();
    let settings = Settings::new(&cable.url()).set("WEB_DIR", web.path().to_str().unwrap());
    let server = settings.start_ready().await;
    assert_eq!(ask(&server).await.status(), 401);

    cable.freeze(true);
    is_away_and_says_so(&server).await;
    cable.freeze(false);
    is_back(&server).await;
}

/// Every connection the server may have is in the middle of a query when its line dies.
#[sqlx::test(migrations = false)]
async fn lines_that_died_in_a_query_are_replaced(db: PgPool) {
    let cable = Cable::plugged_in(&db);
    let server = Settings::new(&cable.url()).start_ready().await;
    let lock = hold_up_logins(&db).await;
    let logins = (0..10).map(|n| server.wrong_login(&format!("03 000 10{n}")).send());
    let logins: Vec<_> = logins.map(tokio::spawn).collect();
    wait_for_blocked(&db, 10).await;

    cable.freeze(true);
    logins.iter().for_each(tokio::task::JoinHandle::abort);
    lock.commit().await.unwrap();
    server.wait_until(503, "/readyz").await;
    cable.freeze(false);
    is_back(&server).await;
}

#[sqlx::test(migrations = false)]
async fn it_waits_for_a_database_that_starts_later(db: PgPool) {
    let mut cable = Cable::unplugged(&db);
    let server = Settings::new(&cable.url()).start();
    assert_eq!(server.get("/healthz").await.status(), 200);
    assert_eq!(server.get("/readyz").await.status(), 503);
    answers_503_quickly(&server).await;

    cable.plug_in();
    is_back(&server).await;
}

#[sqlx::test(migrations = false)]
async fn it_can_be_stopped_while_it_waits_for_the_database(db: PgPool) {
    let cable = Cable::unplugged(&db);
    let mut server = Settings::new(&cable.url()).start();
    server.ask_to_stop();
    assert_eq!(server.wait_for_end().await.code(), Some(0));
}
