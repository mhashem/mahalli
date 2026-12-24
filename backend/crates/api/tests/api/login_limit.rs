use std::time::Duration;

use futures::future::join_all;
use serde_json::json;
use sqlx::PgPool;

use crate::support::{PASSWORD, Server};

const WRONG: &str = "not the password";
const MINUTE: Duration = Duration::from_secs(60);

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_sixth_failure_in_fifteen_minutes_is_told_to_wait(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    for _ in 0..5 {
        server
            .guest()
            .login("03 000 001", WRONG)
            .await
            .refused(401, "unauthorized");
        server.pass(MINUTE);
    }
    let sixth = server.guest().login("+9613000001", WRONG).await;
    sixth.refused(429, "too_many");
    assert_eq!(sixth.headers["retry-after"], "600");
    server
        .guest()
        .login("03 000 001", PASSWORD)
        .await
        .refused(429, "too_many");

    server.pass(MINUTE * 10);
    server.sign_in("03 000 001", PASSWORD).await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_unknown_phone_is_limited_too(db: PgPool) {
    let server = Server::new(db);
    for _ in 0..5 {
        server
            .guest()
            .login("03 000 009", WRONG)
            .await
            .refused(401, "unauthorized");
    }
    server
        .guest()
        .login("03 000 009", WRONG)
        .await
        .refused(429, "too_many");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn signing_in_forgets_the_failures(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    for _ in 0..2 {
        for _ in 0..4 {
            server
                .guest()
                .login("03 000 001", WRONG)
                .await
                .refused(401, "unauthorized");
        }
        server.sign_in("03 000 001", PASSWORD).await;
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn guesses_sent_at_once_are_all_counted(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let guest = server.guest();
    let replies = join_all((0..12).map(|_| guest.login("03 000 001", WRONG))).await;
    assert_eq!(replies.iter().filter(|r| r.status == 401).count(), 5);
    assert_eq!(replies.iter().filter(|r| r.status == 429).count(), 7);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn one_address_cannot_try_many_phones(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let attacker = server.guest().at_address("192.0.2.7");
    for n in 100..130 {
        attacker
            .login(&format!("03 000 {n}"), WRONG)
            .await
            .refused(401, "unauthorized");
    }
    attacker
        .login("03 000 001", PASSWORD)
        .await
        .refused(429, "too_many");
    let neighbour = server.guest().at_address("192.0.2.8");
    assert_eq!(neighbour.login("03 000 001", PASSWORD).await.status, 200);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn one_ipv6_network_counts_as_one_address(db: PgPool) {
    let server = Server::new(db);
    for n in 100..130 {
        let guest = server.guest().at_address(&format!("2001:db8:0:1::{n}"));
        guest
            .login(&format!("03 000 {n}"), WRONG)
            .await
            .refused(401, "unauthorized");
    }
    let guest = server.guest().at_address("2001:db8:0:1:ffff::1");
    guest.login("03 000 200", WRONG).await.refused(429, "too_many");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn behind_our_proxy_the_address_is_the_one_the_proxy_saw(db: PgPool) {
    let server = Server::new(db).behind_proxy();
    let caller = |seen: &str| {
        server
            .guest()
            .with_header("x-forwarded-for", &format!("198.51.100.1, {seen}"))
    };
    for n in 100..130 {
        caller("192.0.2.7")
            .login(&format!("03 000 {n}"), WRONG)
            .await
            .refused(401, "unauthorized");
    }
    caller("192.0.2.7")
        .login("03 000 200", WRONG)
        .await
        .refused(429, "too_many");
    caller("192.0.2.8")
        .login("03 000 200", WRONG)
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_a_proxy_a_forged_address_changes_nothing(db: PgPool) {
    let server = Server::new(db);
    for n in 100..130 {
        let forged = server
            .guest()
            .with_header("x-forwarded-for", &format!("192.0.2.{n}"));
        forged
            .login(&format!("03 000 {n}"), WRONG)
            .await
            .refused(401, "unauthorized");
    }
    server
        .guest()
        .login("03 000 200", WRONG)
        .await
        .refused(429, "too_many");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn guessing_the_current_password_is_limited_like_login(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let guess = json!({ "current": WRONG, "next": "another long password" });
    for _ in 0..5 {
        owner
            .post("/me/password", guess.clone())
            .await
            .refused(403, "forbidden");
    }
    owner.post("/me/password", guess).await.refused(429, "too_many");
}
