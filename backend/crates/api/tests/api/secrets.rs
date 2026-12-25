use std::time::{Duration, Instant};

use serde_json::json;
use sqlx::PgPool;

use crate::support::{PASSWORD, Server, WRONG, cashier, manager};

/// Every row of every table as text, the way someone with a stolen backup reads it.
async fn whole_database(db: &PgPool) -> String {
    let tables: Vec<String> = sqlx::query_scalar(
        "select table_name::text from information_schema.tables
         where table_schema = 'public' and table_type = 'BASE TABLE'",
    )
    .fetch_all(db)
    .await
    .unwrap();
    let mut all = String::new();
    for table in tables {
        let sql = format!("select coalesce(string_agg(t::text, ' '), '') from \"{table}\" t");
        let rows: String = sqlx::query_scalar(sqlx::AssertSqlSafe(sql))
            .fetch_one(db)
            .await
            .unwrap();
        all.push_str(&rows);
    }
    all
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_stolen_database_holds_no_password_pin_or_token(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let signed_in = server.guest().login("03 000 001", &PASSWORD).await;
    let cookie = signed_in.headers["set-cookie"].to_str().unwrap();
    let session = cookie.split(['=', ';']).nth(1).unwrap();
    let branch = owner.first_branch().await;
    let (_, device) = owner.enrol(&branch).await;
    owner.create("/users", manager("03 000 002", &[&branch])).await;
    let mut till = cashier(&[&branch]);
    till["pin"] = json!("7391");
    let cashier = owner.create("/users", till).await;

    let database = whole_database(&server.db).await;
    assert!(database.contains("+9613000001"), "the dump sees the tables");
    for secret in [PASSWORD.as_str(), session, &device] {
        assert!(secret.len() >= 16);
        // bytea prints as hex, so a token kept as raw bytes would show as itself, and as text hex-encoded
        assert!(!database.contains(secret), "a secret is stored as it is");
        assert!(
            !database.contains(&hex::encode(secret)),
            "a secret is stored as its bytes"
        );
    }
    let hashes: Vec<String> =
        sqlx::query_scalar("select password_hash from users where password_hash is not null")
            .fetch_all(&server.db)
            .await
            .unwrap();
    assert_eq!(hashes.len(), 2);
    assert!(
        hashes
            .iter()
            .all(|h| h.starts_with("$argon2id$v=19$m=19456,t=2,p=1$"))
    );
    assert_ne!(
        hashes[0], hashes[1],
        "the same password has another salt for each user"
    );
    let (salt, hash): (Vec<u8>, Vec<u8>) =
        sqlx::query_as("select pin_salt, pin_hash from users where id = $1::uuid")
            .bind(&cashier)
            .fetch_one(&server.db)
            .await
            .unwrap();
    assert_eq!((salt.len(), hash.len()), (16, 32));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_unknown_phone_costs_as_much_work_as_a_wrong_password(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let (mut known, mut unknown) = (Duration::MAX, Duration::MAX);
    // In turns, so a machine that is busy for a moment slows both.
    for _ in 0..4 {
        for (phone, best) in [("03 000 001", &mut known), ("03 000 002", &mut unknown)] {
            let start = Instant::now();
            server
                .guest()
                .login(phone, &WRONG)
                .await
                .refused(401, "unauthorized");
            *best = start.elapsed().min(*best);
        }
    }
    // Skipping the hash makes the unknown phone many times faster; half leaves room for a busy machine.
    assert!(unknown > known / 2, "known {known:?}, unknown {unknown:?}");
}
