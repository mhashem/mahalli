//! Whose address the login limit counts. The key it keeps in the database shows what was believed.
use sqlx::PgPool;

use crate::support::{Mahalli, Settings};

async fn counted(db: &PgPool, server: &Mahalli, forwarded: &[&str]) -> String {
    let mut login = server.wrong_login("03 000 009");
    for value in forwarded {
        login = login.header("x-forwarded-for", *value);
    }
    sqlx::query("delete from login_attempts")
        .execute(db)
        .await
        .unwrap();
    assert_eq!(login.send().await.unwrap().status(), 401);
    let key: String = sqlx::query_scalar("select key from login_attempts where key like 'address:%'")
        .fetch_one(db)
        .await
        .unwrap();
    key.strip_prefix("address:").unwrap().to_owned()
}

#[sqlx::test(migrations = false)]
async fn nobody_is_believed_by_default(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    assert_eq!(counted(&db, &server, &[]).await, "127.0.0.1");
    assert_eq!(counted(&db, &server, &["192.0.2.7"]).await, "127.0.0.1");
}

#[sqlx::test(migrations = false)]
async fn a_caller_outside_the_trusted_networks_is_not_believed(db: PgPool) {
    let settings = Settings::of(&db).set("TRUSTED_PROXIES", "10.0.0.0/8, 2001:db8::/32");
    let server = settings.start_ready().await;
    assert_eq!(counted(&db, &server, &["192.0.2.7"]).await, "127.0.0.1");
}

#[sqlx::test(migrations = false)]
async fn a_trusted_proxy_is_believed_about_the_last_step_only(db: PgPool) {
    let settings = Settings::of(&db).set("TRUSTED_PROXIES", "127.0.0.1, 10.0.0.0/8");
    let server = settings.start_ready().await;
    for (forwarded, expected) in [
        (&["192.0.2.7"][..], "192.0.2.7"),
        // What the caller wrote itself stands before what the proxy added.
        (&["198.51.100.1, 192.0.2.7"], "192.0.2.7"),
        (&["198.51.100.1", "192.0.2.7"], "192.0.2.7"),
        // A second proxy of ours is not the caller.
        (&["198.51.100.1, 192.0.2.7, 10.1.2.3"], "192.0.2.7"),
        // A caller cannot pass for one of our proxies to hide behind what it wrote before that.
        (&["198.51.100.1, 10.9.9.9, 192.0.2.7"], "192.0.2.7"),
        (&["2001:db8:0:1::7"], "2001:db8:0:1::"),
        (&["::ffff:192.0.2.7"], "192.0.2.7"),
        // Nothing to go by: the proxy itself, never the caller's word.
        (&["198.51.100.1, unknown"], "127.0.0.1"),
        (&["198.51.100.1, "], "127.0.0.1"),
        (&["10.1.2.3"], "127.0.0.1"),
        (&[], "127.0.0.1"),
    ] {
        assert_eq!(counted(&db, &server, forwarded).await, expected, "{forwarded:?}");
    }
}

#[sqlx::test(migrations = false)]
async fn a_forged_address_does_not_get_past_the_limit(db: PgPool) {
    let settings = Settings::of(&db).set("TRUSTED_PROXIES", "127.0.0.1");
    let server = settings.start_ready().await;
    let mut last = 0;
    for n in 0..31 {
        let login = server
            .wrong_login(&format!("03 000 {}", 100 + n))
            .header("x-forwarded-for", format!("198.51.100.{n}, 192.0.2.7"));
        last = login.send().await.unwrap().status().as_u16();
        assert_eq!(last == 429, n == 30, "try {n}: {last}");
    }
    assert_eq!(last, 429);
}
