use futures::future::join;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{PASSWORD, Server, cashier, manager};

fn owner_body(phone: &str) -> Value {
    json!({ "name": "شريك", "role": "owner", "phone": phone, "password": PASSWORD, "branchIds": [] })
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_owner_adds_people_and_no_answer_shows_a_secret(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let branch = owner.first_branch().await;

    let rana = owner.post("/users", manager("03 000 002", &[&branch])).await;
    assert_eq!(rana.status, 201);
    assert_eq!(
        rana.body,
        json!({ "id": rana.id_at("/id"), "name": "رنا", "role": "manager", "phone": "+9613000002",
                "active": true, "branchIds": [branch], "hasPin": false })
    );
    let ali = owner.post("/users", cashier(&[&branch])).await;
    assert_eq!(
        ali.body,
        json!({ "id": ali.id_at("/id"), "name": "علي", "role": "cashier",
                "active": true, "branchIds": [branch], "hasPin": true })
    );
    let everyone = owner.get("/users").await.body;
    assert_eq!(everyone.as_array().unwrap().len(), 3);
    assert_eq!((&everyone[1], &everyone[2]), (&rana.body, &ali.body));
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn each_role_needs_its_own_way_in(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let without = |mut body: Value, field: &str| {
        body.as_object_mut().unwrap().remove(field);
        body
    };
    let with = |mut body: Value, field: &str, value: Value| {
        body[field] = value;
        body
    };
    let rana = manager("03 000 002", &[]);
    for bad in [
        without(rana.clone(), "phone"),
        without(rana.clone(), "password"),
        with(rana.clone(), "password", json!("short")),
        with(rana.clone(), "phone", json!("12")),
        with(rana.clone(), "name", json!("")),
        with(rana.clone(), "role", json!("admin")),
        without(owner_body("03 000 003"), "password"),
        without(cashier(&[]), "pin"),
        with(cashier(&[]), "pin", json!("123")),
        with(cashier(&[]), "pin", json!("12a4")),
        with(cashier(&[]), "password", json!(PASSWORD)),
    ] {
        owner.post("/users", bad).await.refused(400, "bad_request");
    }
    owner
        .post("/users", with(rana, "phone", json!("+9613000001")))
        .await
        .refused(409, "conflict");
    assert_eq!(owner.get("/users").await.body.as_array().unwrap().len(), 1);
    assert_eq!(
        owner
            .post("/users", with(cashier(&[]), "pin", json!("١٢٣٤")))
            .await
            .status,
        201
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_pin_is_hashed_the_way_the_till_checks_it(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let mut body = cashier(&[]);
    body["pin"] = json!("١٢٣٤");
    owner.create("/users", body).await;
    let (salt, hash): (Vec<u8>, Vec<u8>) =
        sqlx::query_as("select pin_salt, pin_hash from users where role = 'cashier'")
            .fetch_one(&server.db)
            .await
            .unwrap();
    let rounds = std::num::NonZeroU32::new(210_000).unwrap();
    ring::pbkdf2::verify(ring::pbkdf2::PBKDF2_HMAC_SHA256, rounds, &salt, b"1234", &hash).unwrap();
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn an_owner_changes_a_user(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let user = owner.create("/users", manager("03 000 002", &[])).await;
    let path = format!("/users/{user}");

    let change = json!({ "name": "رنا الجديدة", "phone": "71 000 001", "pin": "4321" });
    let reply = owner.patch(&path, change).await;
    assert_eq!(reply.status, 200);
    assert_eq!(
        reply.body,
        json!({ "id": user, "name": "رنا الجديدة", "role": "manager", "phone": "+96171000001",
                "active": true, "branchIds": [], "hasPin": true })
    );
    for (field, bad, code) in [
        ("phone", json!("03 000 001"), (409, "conflict")),
        ("phone", json!("12"), (400, "bad_request")),
        ("name", json!(""), (400, "bad_request")),
        ("pin", json!("12345"), (400, "bad_request")),
        ("password", json!("short"), (400, "bad_request")),
    ] {
        owner
            .patch(&path, json!({ field: bad }))
            .await
            .refused(code.0, code.1);
    }
    assert_eq!(owner.get("/users").await.body[1], reply.body);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_new_role_brings_its_own_needs(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let ali = format!("/users/{}", owner.create("/users", cashier(&[])).await);
    owner
        .patch(&ali, json!({ "role": "manager" }))
        .await
        .refused(400, "bad_request");
    let raise = json!({ "role": "manager", "phone": "03 000 002", "password": PASSWORD });
    assert_eq!(owner.patch(&ali, raise).await.status, 200);

    let ali_in = server.sign_in("03 000 002", PASSWORD).await;
    assert_eq!(
        owner.patch(&ali, json!({ "role": "cashier" })).await.body["role"],
        "cashier"
    );
    ali_in.get("/me").await.refused(401, "unauthorized");
    server
        .guest()
        .login("03 000 002", PASSWORD)
        .await
        .refused(401, "unauthorized");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn turning_a_user_off_ends_their_sessions(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let path = format!(
        "/users/{}",
        owner.create("/users", manager("03 000 002", &[])).await
    );
    let manager = server.sign_in("03 000 002", PASSWORD).await;
    assert_eq!(manager.get("/me").await.status, 200);

    assert_eq!(
        owner.patch(&path, json!({ "active": false })).await.body["active"],
        false
    );
    manager.get("/me").await.refused(401, "unauthorized");
    server
        .guest()
        .login("03 000 002", PASSWORD)
        .await
        .refused(401, "unauthorized");
    owner.patch(&path, json!({ "active": true })).await;
    manager.get("/me").await.refused(401, "unauthorized");
    server.sign_in("03 000 002", PASSWORD).await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_password_set_by_the_owner_ends_the_sessions_of_the_user(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let path = format!(
        "/users/{}",
        owner.create("/users", manager("03 000 002", &[])).await
    );
    let manager = server.sign_in("03 000 002", PASSWORD).await;
    owner
        .patch(&path, json!({ "password": "another long password" }))
        .await;
    manager.get("/me").await.refused(401, "unauthorized");
    server.sign_in("03 000 002", "another long password").await;
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn ones_own_password_changes_only_with_the_current_one(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let own = format!("/users/{}", owner.get("/me").await.id_at("/user/id"));
    owner
        .patch(&own, json!({ "password": "another long password" }))
        .await
        .refused(400, "bad_request");
    assert_eq!(owner.patch(&own, json!({ "pin": "1234" })).await.status, 200);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_last_active_owner_stays(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let own = format!("/users/{}", owner.get("/me").await.id_at("/user/id"));
    owner
        .patch(&own, json!({ "active": false }))
        .await
        .refused(409, "conflict");
    owner
        .patch(&own, json!({ "role": "manager" }))
        .await
        .refused(409, "conflict");

    let partner = owner.create("/users", owner_body("03 000 002")).await;
    owner
        .patch(&format!("/users/{partner}"), json!({ "active": false }))
        .await;
    owner
        .patch(&own, json!({ "active": false }))
        .await
        .refused(409, "conflict");
    owner
        .patch(&format!("/users/{partner}"), json!({ "active": true }))
        .await;
    assert_eq!(owner.patch(&own, json!({ "role": "manager" })).await.status, 200);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn two_owners_leaving_at_once_leave_one_behind(db: PgPool) {
    let server = Server::new(db);
    let first = server.owner("03 000 001").await;
    let partner = first.create("/users", owner_body("03 000 002")).await;
    let second = server.sign_in("03 000 002", PASSWORD).await;
    let own = first.get("/me").await.id_at("/user/id");
    let (own, partner) = (format!("/users/{own}"), format!("/users/{partner}"));
    let off = json!({ "active": false });
    let (a, b) = join(first.patch(&own, off.clone()), second.patch(&partner, off)).await;
    let mut answers = [a.status, b.status];
    answers.sort_unstable();
    assert_eq!(answers, [200, 409]);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_manager_cannot_see_or_change_people(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let user = owner
        .create("/users", manager("03 000 002", &[&owner.first_branch().await]))
        .await;
    let manager = server.sign_in("03 000 002", PASSWORD).await;
    manager.get("/users").await.refused(403, "forbidden");
    manager
        .post("/users", cashier(&[]))
        .await
        .refused(403, "forbidden");
    manager
        .patch(&format!("/users/{user}"), json!({ "role": "owner" }))
        .await
        .refused(403, "forbidden");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn who_changed_what_is_written_down(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    let me = owner.get("/me").await.id_at("/user/id");
    let user = owner.create("/users", cashier(&[])).await;
    owner
        .patch(
            &format!("/users/{user}"),
            json!({ "pin": "9876", "active": false }),
        )
        .await;

    let rows: Vec<(String, String, Value)> = sqlx::query_as(
        "select by_user::text, action, details from audit where target = $1::uuid order by id",
    )
    .bind(&user)
    .fetch_all(&server.db)
    .await
    .unwrap();
    assert_eq!(
        rows[0],
        (me.clone(), "user_added".into(), json!({ "role": "cashier" }))
    );
    assert_eq!(
        rows[1],
        (me, "user_changed".into(), json!({ "changed": ["pin", "active"] }))
    );
}
