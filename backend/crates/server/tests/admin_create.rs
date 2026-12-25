//! Runs the built `mahalli admin create` against a real database.
#![allow(clippy::unwrap_used)] // helpers outside #[test] count as code

use std::env;
use std::net::SocketAddr;
use std::process::{Command, Output, Stdio};

use axum::body::Body;
use axum::extract::ConnectInfo;
use axum::http::Request;
use mahalli_api::{AppState, Clock};
use serde_json::json;
use sqlx::PgPool;
use tower::ServiceExt;

const PHONE: &str = "03 900 001";
/// Not a password of anything: it lives as long as one test.
const PASSWORD: &str = "only-for-this-test";

async fn create(db: &PgPool, args: &[&str], password: Option<&str>) -> Output {
    let name: String = sqlx::query_scalar("select current_database()")
        .fetch_one(db)
        .await
        .unwrap();
    let url = env::var("DATABASE_URL").unwrap();
    let (server, _) = url.rsplit_once('/').unwrap();
    let mut command = Command::new(env!("CARGO_BIN_EXE_mahalli"));
    command.args(["admin", "create"]).args(args);
    command.env("DATABASE_URL", format!("{server}/{name}"));
    command.env_remove("MAHALLI_ADMIN_PASSWORD");
    if let Some(password) = password {
        command.env("MAHALLI_ADMIN_PASSWORD", password);
    }
    command.stdin(Stdio::null()).output().unwrap()
}

async fn admins(db: &PgPool) -> i64 {
    sqlx::query_scalar("select count(*) from platform_admins")
        .fetch_one(db)
        .await
        .unwrap()
}

async fn login_status(db: PgPool) -> u16 {
    let app = mahalli_api::app(AppState {
        whatsapp: None,
        db,
        clock: Clock::system(),
        behind_proxy: false,
    });
    let request = Request::post("/api/v1/admin/login")
        .header("content-type", "application/json")
        .header("x-mahalli", "1")
        .extension(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 1))))
        .body(Body::from(
            json!({ "phone": PHONE, "password": PASSWORD }).to_string(),
        ))
        .unwrap();
    app.oneshot(request).await.unwrap().status().as_u16()
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_command_makes_an_admin_who_can_sign_in(db: PgPool) {
    let made = create(&db, &["--name", "Nour", "--phone", PHONE], Some(PASSWORD)).await;
    let said = format!("{made:?}");
    assert!(made.status.success(), "{said}");
    assert!(!said.contains(PASSWORD));
    assert_eq!(login_status(db.clone()).await, 200);

    let again = create(&db, &["--name", "Nour", "--phone", PHONE], Some(PASSWORD)).await;
    assert!(!again.status.success(), "a phone is one admin");
    assert_eq!(admins(&db).await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_command_refuses_what_is_missing_or_wrong(db: PgPool) {
    for (args, password) in [
        (vec!["--name", "Nour"], Some(PASSWORD)),
        (vec!["--name", "Nour", "--phone"], Some(PASSWORD)),
        (vec!["--name", "Nour", "--phone", "12"], Some(PASSWORD)),
        (vec!["--name", "Nour", "--phone", PHONE], Some("short")),
        (
            vec!["--name", "Nour", "--phone", PHONE, "--password", PASSWORD],
            Some(PASSWORD),
        ),
    ] {
        let refused = create(&db, &args, password).await;
        assert!(!refused.status.success(), "{args:?}");
        assert!(!refused.stderr.is_empty(), "{args:?} says why");
    }
    assert_eq!(admins(&db).await, 0);
}
