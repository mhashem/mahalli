use std::time::{Duration, Instant};

use sqlx::PgPool;

use crate::support::Settings;

#[sqlx::test(migrations = false)]
async fn on_a_fresh_database_it_is_ready_within_five_seconds(db: PgPool) {
    let start = Instant::now();
    let server = Settings::of(&db).start_ready().await;
    assert!(start.elapsed() < Duration::from_secs(5), "{:?}", start.elapsed());

    assert_eq!(server.get("/healthz").await.status(), 200);
    server.sign_up("03 000 001").await;
}

#[sqlx::test(migrations = false)]
async fn it_starts_again_on_its_own_database(db: PgPool) {
    drop(Settings::of(&db).start_ready().await);
    Settings::of(&db).start_ready().await;
}

#[test]
fn every_wrong_setting_is_named_at_once_without_its_value() {
    let output = Settings::new("mysql://root:hush@localhost/shop")
        .set("LISTEN", "8080")
        .set("INTERNAL_LISTEN", "here")
        .set("PUBLIC_URL", "mahalli.example")
        .set("TRUSTED_PROXIES", "10.0.0.0/8, caddy")
        .set("WEB_DIR", "/nowhere")
        .run();
    assert_eq!(output.status.code(), Some(1));
    let said = String::from_utf8(output.stderr).unwrap();
    for name in [
        "DATABASE_URL",
        "LISTEN",
        "INTERNAL_LISTEN",
        "PUBLIC_URL",
        "TRUSTED_PROXIES",
        "WEB_DIR",
    ] {
        assert!(
            said.contains(&format!("\n  {name}: ")),
            "{name} is missing in: {said}"
        );
    }
    assert!(!said.contains("hush"), "a password was printed: {said}");
}

#[test]
fn a_missing_database_address_is_named() {
    let output = Settings::new("").without("DATABASE_URL").run();
    assert_eq!(output.status.code(), Some(1));
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(said.contains("DATABASE_URL: is not set"), "{said}");
}

/// Rolling back puts the previous release on a database that the newer one already changed.
#[sqlx::test(migrations = false)]
async fn it_starts_on_a_database_that_a_newer_release_changed(db: PgPool) {
    drop(Settings::of(&db).start_ready().await);
    sqlx::query(
        "insert into _sqlx_migrations (version, description, success, checksum, execution_time)
         values (999999, 'of the future', true, '\\x00', 0)",
    )
    .execute(&db)
    .await
    .unwrap();
    Settings::of(&db).start_ready().await;
}

/// A database that is not as this program expects must stop it, not serve wrong answers.
#[sqlx::test(migrations = false)]
async fn a_migration_that_cannot_run_ends_it(db: PgPool) {
    sqlx::query("create table accounts (other text)")
        .execute(&db)
        .await
        .unwrap();
    let mut server = Settings::of(&db).start();
    assert_eq!(server.wait_for_end().await.code(), Some(1));
}
