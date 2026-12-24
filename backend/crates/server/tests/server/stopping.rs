use std::time::Duration;

use sqlx::PgPool;
use tokio::net::TcpStream;

use crate::support::{Settings, hold_up_logins, wait_for_blocked};

#[sqlx::test(migrations = false)]
async fn sigterm_lets_a_running_request_finish(db: PgPool) {
    let mut server = Settings::of(&db).start_ready().await;
    let lock = hold_up_logins(&db).await;
    let login = tokio::spawn(server.wrong_login("03 000 009").send());
    wait_for_blocked(&db, 1).await;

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

async fn wait_until_refused(address: &str) {
    while TcpStream::connect(address).await.is_ok() {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}
