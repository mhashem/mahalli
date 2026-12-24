use std::time::Duration;

use sqlx::PgPool;
use tokio::net::TcpStream;

use crate::support::Settings;

#[sqlx::test(migrations = false)]
async fn sigterm_lets_a_running_request_finish(db: PgPool) {
    let mut server = Settings::of(&db).start_ready().await;
    // The login cannot go on until this lock is gone.
    let mut lock = db.begin().await.unwrap();
    sqlx::query("lock table login_attempts in access exclusive mode")
        .execute(&mut *lock)
        .await
        .unwrap();
    let login = tokio::spawn(server.wrong_login("03 000 009").send());
    wait_for_a_blocked_query(&db).await;

    server.ask_to_stop();
    server.logs.wait_for("stopping");
    wait_until_refused(&server.public.to_string()).await;
    assert!(server.is_running() && !login.is_finished());

    lock.commit().await.unwrap();
    assert_eq!(login.await.unwrap().unwrap().status(), 401);
    assert_eq!(server.wait_for_end().await.code(), Some(0));
    server.logs.wait_for("stopped");
}

#[sqlx::test(migrations = false)]
async fn it_stops_at_once_when_nothing_runs(db: PgPool) {
    let mut server = Settings::of(&db).start_ready().await;
    // Leaves an idle connection open, as a browser does.
    server.get("/healthz").await;
    server.ask_to_stop();
    let end = tokio::time::timeout(Duration::from_secs(3), server.wait_for_end()).await;
    assert_eq!(end.unwrap().code(), Some(0));
}

async fn wait_for_a_blocked_query(db: &PgPool) {
    let blocked = "select count(*) from pg_locks where not granted
                   and database = (select oid from pg_database where datname = current_database())";
    while sqlx::query_scalar::<_, i64>(blocked).fetch_one(db).await.unwrap() == 0 {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

async fn wait_until_refused(address: &str) {
    while TcpStream::connect(address).await.is_ok() {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}
