use std::time::Duration;

use serde_json::json;
use sqlx::PgPool;

use crate::support::{ADMIN_PHONE, PASSWORD, Reply, Server, WRONG};

const DAY: Duration = Duration::from_secs(24 * 60 * 60);

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_admin_signs_in_looks_and_signs_out(db: PgPool) {
    let server = Server::new(db);
    let here = server.admin().await;
    let login = server.guest().admin_login("+961 3 900001", &PASSWORD).await;
    let elsewhere = server.guest().with_cookie(&login);
    assert_eq!(
        login.body,
        json!({ "id": login.body["id"], "name": "نور" }),
        "nothing else about an admin"
    );
    assert_eq!(here.get("/admin/me").await.body, login.body);

    let out = here.post("/admin/logout", json!({})).await;
    assert_eq!(out.status, 204);
    assert!(cookie(&out).contains("Max-Age=0"));
    here.get("/admin/me").await.refused(401, "unauthorized");
    assert_eq!(elsewhere.get("/admin/me").await.status, 200);
    server.pass(DAY * 30);
    elsewhere.get("/admin/me").await.refused(401, "unauthorized");
}

fn cookie(reply: &Reply) -> &str {
    reply.headers["set-cookie"].to_str().unwrap()
}

/// The token of one door under the cookie name of the other, which a browser never sends but a person can.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_token_opens_only_its_own_door(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    let user = server.guest().login("03 000 001", &PASSWORD).await;
    server.admin().await;
    let admin = server.guest().admin_login(ADMIN_PHONE, &PASSWORD).await;
    let token = |reply: &Reply| {
        let pair = cookie(reply).split(';').next().unwrap();
        pair.split_once('=').unwrap().1.to_owned()
    };
    let with = |name: &str, token: &str| server.guest().with_header("cookie", &format!("{name}={token}"));

    let (user, admin) = (token(&user), token(&admin));
    assert_eq!(with("mahalli_session", &user).get("/me").await.status, 200);
    assert_eq!(with("mahalli_admin", &admin).get("/admin/me").await.status, 200);
    with("mahalli_admin", &user)
        .get("/admin/me")
        .await
        .refused(401, "unauthorized");
    with("mahalli_session", &admin)
        .get("/me")
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_passwords_of_one_door_do_not_open_the_other(db: PgPool) {
    let server = Server::new(db);
    server.owner("03 000 001").await;
    server.admin().await;
    let owner_as_admin = server.guest().admin_login("03 000 001", &PASSWORD).await;
    owner_as_admin.refused(401, "unauthorized");
    let wrong = server.guest().admin_login(ADMIN_PHONE, &WRONG).await;
    assert_eq!(
        owner_as_admin.body, wrong.body,
        "an unknown phone looks like a wrong password"
    );
    server
        .guest()
        .login(ADMIN_PHONE, &PASSWORD)
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn admin_guesses_are_limited_and_do_not_lock_the_portal(db: PgPool) {
    let server = Server::new(db);
    server.owner(ADMIN_PHONE).await;
    server.admin().await;
    for _ in 0..5 {
        server
            .guest()
            .admin_login(ADMIN_PHONE, &WRONG)
            .await
            .refused(401, "unauthorized");
    }
    server
        .guest()
        .admin_login(ADMIN_PHONE, &PASSWORD)
        .await
        .refused(429, "too_many");
    server.sign_in(ADMIN_PHONE, &PASSWORD).await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_admin_who_is_turned_off_is_out_at_once(db: PgPool) {
    let server = Server::new(db);
    let admin = server.admin().await;
    server.run("update platform_admins set active = false").await;
    admin.get("/admin/me").await.refused(401, "unauthorized");
    server
        .guest()
        .admin_login(ADMIN_PHONE, &PASSWORD)
        .await
        .refused(401, "unauthorized");
}
