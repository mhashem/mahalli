//! What holds for every request, whatever the route.
use axum::body::Body;
use serde_json::json;
use sqlx::PgPool;

use crate::support::{PASSWORD, Server, signup};

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_change_needs_our_header_so_another_site_cannot_send_it(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await.without_header("x-mahalli");
    assert_eq!(owner.get("/me").await.status, 200);
    owner.post("/logout", json!({})).await.refused(403, "forbidden");
    owner
        .patch(&format!("/branches/{}", owner.first_branch().await), json!({}))
        .await
        .refused(403, "forbidden");
    let guest = server.guest().without_header("x-mahalli");
    guest
        .post("/signup", signup("03 000 002"))
        .await
        .refused(403, "forbidden");
    guest
        .login("03 000 001", &PASSWORD)
        .await
        .refused(403, "forbidden");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn mistakes_of_the_client_have_the_shape_of_every_error(db: PgPool) {
    let server = Server::new(db);
    let guest = server.guest();
    guest
        .send("POST", "/login", Body::from("{"))
        .await
        .refused(400, "bad_request");
    guest
        .post("/login", json!({ "phone": 1 }))
        .await
        .refused(400, "bad_request");
    guest.get("/nothing-here").await.refused(404, "not_found");
    guest.delete("/login").await.refused(404, "not_found");
    let owner = server.owner("03 000 001").await;
    owner
        .get("/branches/not-an-id/devices")
        .await
        .refused(404, "not_found");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_body_over_two_megabytes_is_refused(db: PgPool) {
    let server = Server::new(db);
    let huge = json!({ "phone": "0".repeat(2 * 1024 * 1024), "password": "" });
    server
        .guest()
        .post("/login", huge)
        .await
        .refused(413, "too_large");
}

/// Something shorter than the 20 seconds of a call must say so: the till and the portal then try again by themselves.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn when_every_connection_is_busy_callers_are_told_to_come_back(db: PgPool) {
    let one = mahalli_store::pool(db.connect_options().as_ref().clone(), 1);
    let server = Server::new(one.clone());
    let owner = server.owner("03 000 001").await;
    let (_, token) = owner.enrol(&owner.first_branch().await).await;
    let till = server
        .guest()
        .with_header("authorization", &format!("Bearer {token}"));

    let taken = one.acquire().await.unwrap();
    let nothing = json!({ "events": [], "after": 0, "pending": 0, "version": "1" });
    for reply in [owner.get("/me").await, till.post("/sync", nothing.clone()).await] {
        let wait = reply.headers["retry-after"].to_str().unwrap().to_owned();
        assert!((1..=10).contains(&wait.parse::<u64>().unwrap()), "{wait}");
        reply.refused(503, "unavailable");
    }
    drop(taken);
    assert_eq!(owner.get("/me").await.status, 200);
    assert_eq!(till.post("/sync", nothing).await.status, 200);
}
