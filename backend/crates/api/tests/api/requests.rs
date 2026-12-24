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
