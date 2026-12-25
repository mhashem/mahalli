use axum::Router;
use axum::routing::get;
use mahalli_api::auth::Device;
use serde_json::json;
use sqlx::PgPool;

use crate::support::{Client, PASSWORD, Server, branch, manager};

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn tills_of_a_branch_are_enrolled_numbered_and_listed(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let path = format!("/branches/{}/devices", owner.first_branch().await);

    let reply = owner.post(&path, json!({ "name": "الكاسة" })).await;
    assert_eq!(reply.status, 201);
    assert_eq!(reply.id_at("/token").len(), 64);
    let device = &reply.body["device"];
    assert_eq!(
        *device,
        json!({ "id": device["id"], "name": "الكاسة", "number": 1, "lastSeenAt": null,
                "pending": 0, "version": null, "revoked": false })
    );
    assert_eq!(
        owner.post(&path, json!({ "name": "تانية" })).await.body["device"]["number"],
        2
    );
    let listed = owner.get(&path).await.body;
    assert_eq!((listed.as_array().unwrap().len(), &listed[0]), (2, device));
    assert_eq!(owner.get("/branches").await.body[0]["devices"], 2);
    owner
        .post(&path, json!({ "name": "" }))
        .await
        .refused(400, "bad_request");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn tills_enrolled_at_once_get_different_numbers(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    futures::future::join_all((0..6).map(|_| owner.enrol(&branch))).await;
    let listed = owner.get(&format!("/branches/{branch}/devices")).await.body;
    let numbers: Vec<i64> = listed
        .as_array()
        .unwrap()
        .iter()
        .map(|d| d["number"].as_i64().unwrap())
        .collect();
    assert_eq!(numbers, [1, 2, 3, 4, 5, 6]);
}

fn who_is_calling(server: Server) -> Server {
    let handler = |device: Device| async move { axum::Json(json!({ "branch": device.branch_id })) };
    server.with_router(|state| Router::new().route("/api/v1/who", get(handler)).with_state(state))
}

fn till<'a>(server: &'a Server, token: &str) -> Client<'a> {
    server
        .guest()
        .with_header("authorization", &format!("Bearer {token}"))
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_token_opens_its_branch_until_it_is_revoked(db: PgPool) {
    let server = Server::new(db.clone());
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    let (id, token) = owner.enrol(&branch).await;
    let (_, other) = owner.enrol(&branch).await;
    let tills = who_is_calling(Server::new(db));
    assert_eq!(till(&tills, &token).get("/who").await.body["branch"], branch);

    assert_eq!(owner.delete(&format!("/devices/{id}")).await.status, 204);
    assert_eq!(
        owner.delete(&format!("/devices/{id}")).await.status,
        204,
        "twice is the same as once"
    );
    till(&tills, &token)
        .get("/who")
        .await
        .refused(401, "unauthorized");
    assert_eq!(till(&tills, &other).get("/who").await.status, 200);
    let listed = owner.get(&format!("/branches/{branch}/devices")).await.body;
    assert_eq!(
        (&listed[0]["revoked"], &listed[1]["revoked"]),
        (&json!(true), &json!(false))
    );
    assert_eq!(owner.get("/branches").await.body[0]["devices"], 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn only_a_token_of_ours_opens_a_branch(db: PgPool) {
    let server = Server::new(db.clone());
    server.owner("03 000 001").await;
    let tills = who_is_calling(Server::new(db));
    tills.guest().get("/who").await.refused(401, "unauthorized");
    for token in ["", "abc", &"0".repeat(64)] {
        till(&tills, token).get("/who").await.refused(401, "unauthorized");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_till_of_a_stopped_account_still_gets_in(db: PgPool) {
    let server = Server::new(db.clone());
    let owner = server.owner("03 000 001").await;
    let (_, token) = owner.enrol(&owner.first_branch().await).await;
    sqlx::query("update accounts set active = false")
        .execute(&db)
        .await
        .unwrap();
    let tills = who_is_calling(Server::new(db));
    assert_eq!(till(&tills, &token).get("/who").await.status, 200);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_handles_the_tills_of_given_branches_only(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let given = owner.first_branch().await;
    let other = owner.create("/branches", branch("فرع تاني")).await;
    let (foreign_till, _) = owner.enrol(&other).await;
    owner.create("/users", manager("03 000 002", &[&given])).await;
    let manager = server.sign_in("03 000 002", &PASSWORD).await;

    let (own_till, _) = manager.enrol(&given).await;
    assert_eq!(manager.delete(&format!("/devices/{own_till}")).await.status, 204);
    let path = format!("/branches/{other}/devices");
    manager.get(&path).await.refused(403, "forbidden");
    manager
        .post(&path, json!({ "name": "x" }))
        .await
        .refused(403, "forbidden");
    manager
        .delete(&format!("/devices/{foreign_till}"))
        .await
        .refused(403, "forbidden");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_till_learns_who_it_is_from_its_token(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;
    owner.enrol(&branch).await;
    let (id, token) = owner.enrol(&branch).await;
    let listed = owner.get(&format!("/branches/{branch}/devices")).await.body;
    let reply = till(&server, &token).get("/device").await;
    assert_eq!(
        reply.body,
        json!({ "id": id, "name": listed[1]["name"], "number": 2, "branchId": branch })
    );
    owner.delete(&format!("/devices/{id}")).await;
    till(&server, &token)
        .get("/device")
        .await
        .refused(401, "unauthorized");
}
