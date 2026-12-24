use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{PASSWORD, Server, branch, manager};

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_owner_adds_a_branch_that_opens_with_its_rate_and_drawer(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let reply = owner.post("/branches", branch("  فرع البحر ")).await;
    assert_eq!(reply.status, 201);
    let id = reply.id_at("/id");
    assert_eq!(
        reply.body,
        json!({
            "id": id, "name": "فرع البحر", "area": "صيدا", "active": true,
            "timezone": "Asia/Beirut", "devices": 0, "lastSeenAt": null,
        })
    );
    assert_eq!(owner.get("/branches").await.body[1], reply.body);
    assert_eq!(
        events(&server, &id).await,
        [(
            1,
            json!({ "type": "branchOpened", "name": "فرع البحر", "rate": 89_500, "openU": 5_000, "openL": 2_000_000 })
        )]
    );
}

async fn events(server: &Server, branch: &str) -> Vec<(i64, Value)> {
    sqlx::query_as("select seq, body from events where branch_id = $1::uuid order by seq")
        .bind(branch)
        .fetch_all(&server.db)
        .await
        .unwrap()
}

async fn till_event(server: &Server, branch: &str, body: Value) -> String {
    sqlx::query_scalar(
        "with next as (update branches set last_seq = last_seq + 1 where id = $1::uuid returning id, last_seq)
         insert into events (branch_id, seq, id, at, by_user, body)
         select id, last_seq, gen_random_uuid(), now(), (select id from users limit 1), $2 from next
         returning id::text",
    )
    .bind(branch)
    .bind(body)
    .fetch_one(&server.db)
    .await
    .unwrap()
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_new_branch_can_start_with_the_items_of_another(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let saved = |id: &str, price: i64| {
        json!({ "type": "itemSaved", "item": { "id": id, "name": id, "cat": "food", "price": price,
                "cost": 50, "min": 3, "barcode": "" } })
    };
    till_event(&server, &first, saved("bread", 100)).await;
    till_event(&server, &first, saved("milk", 200)).await;
    till_event(&server, &first, saved("bread", 150)).await;
    let mistake = till_event(&server, &first, saved("bread", 999)).await;
    till_event(&server, &first, json!({ "type": "undone", "eventId": mistake })).await;
    till_event(
        &server,
        &first,
        json!({ "type": "itemRemoved", "itemId": "milk" }),
    )
    .await;
    till_event(
        &server,
        &first,
        json!({ "type": "stockCounted", "itemId": "bread", "qty": 9 }),
    )
    .await;

    let mut body = branch("فرع تاني");
    body["copyItemsFrom"] = json!(first);
    let second = owner.create("/branches", body).await;
    let copied = events(&server, &second).await;
    assert_eq!(copied[0].1["type"], "branchOpened");
    assert_eq!(copied[1..], [(2, saved("bread", 150))]);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_branch_needs_a_name_a_rate_and_a_drawer(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    for (field, bad) in [
        ("name", json!(" ")),
        ("area", json!("x".repeat(81))),
        ("rate", json!(-1)),
        ("openU", json!(-1)),
        ("openL", json!(null)),
        ("copyItemsFrom", json!("not an id")),
    ] {
        let mut body = branch("فرع");
        body[field] = bad;
        owner.post("/branches", body).await.refused(400, "bad_request");
    }
    assert_eq!(owner.get("/branches").await.body.as_array().unwrap().len(), 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_owner_renames_and_closes_a_branch(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let id = owner.first_branch().await;
    let path = format!("/branches/{id}");

    let reply = owner.patch(&path, json!({ "name": "اسم جديد" })).await;
    assert_eq!(reply.status, 200);
    assert_eq!(
        (&reply.body["name"], &reply.body["area"]),
        (&json!("اسم جديد"), &json!("صيدا"))
    );
    let reply = owner
        .patch(&path, json!({ "area": "صور", "active": false }))
        .await;
    assert_eq!(
        (&reply.body["area"], &reply.body["active"]),
        (&json!("صور"), &json!(false))
    );
    assert_eq!(owner.get("/branches").await.body[0], reply.body);
    owner
        .patch(&path, json!({ "name": "" }))
        .await
        .refused(400, "bad_request");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_sees_given_branches_and_cannot_change_them(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let given = owner.first_branch().await;
    owner.create("/branches", branch("فرع تاني")).await;
    owner.create("/users", manager("03 000 002", &[&given])).await;
    let manager = server.sign_in("03 000 002", &PASSWORD).await;

    let seen = manager.get("/branches").await.body;
    assert_eq!(seen.as_array().unwrap().len(), 1);
    assert_eq!(seen[0]["id"], given);
    manager
        .post("/branches", branch("فرع"))
        .await
        .refused(403, "forbidden");
    manager
        .patch(&format!("/branches/{given}"), json!({ "name": "x" }))
        .await
        .refused(403, "forbidden");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn taking_a_branch_from_a_manager_holds_from_the_next_request(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    let user = owner
        .create("/users", manager("03 000 002", &[&first, &second]))
        .await;
    let manager = server.sign_in("03 000 002", &PASSWORD).await;
    let devices = format!("/branches/{second}/devices");
    assert_eq!(manager.get(&devices).await.status, 200);

    let reply = owner
        .patch(&format!("/users/{user}"), json!({ "branchIds": [first] }))
        .await;
    assert_eq!(reply.body["branchIds"], json!([first]));
    manager.get(&devices).await.refused(403, "forbidden");
    assert_eq!(manager.get("/branches").await.body.as_array().unwrap().len(), 1);
}
