use axum::body::Body;
use serde_json::json;
use sqlx::PgPool;

use super::world::{OUR_NUMBER, VERIFY, World, signature, written};
use crate::support::Server;

const STORED: &str = "select count(*) from whatsapp_inbox";
const TO_SEND: &str = "select count(*) from whatsapp_outbox";

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_wrong_missing_or_short_signature_stores_nothing(db: PgPool) {
    let world = World::new(db);
    let body = written("wamid.1", "9613000001", "1");
    let right = signature(&body);
    let of_another = signature("another body");
    let cases = [
        None,
        Some(""),
        Some("sha256="),
        Some(&right[..right.len() - 2]),
        Some(&right["sha256=".len()..]),
        Some(&of_another),
    ];
    for case in cases {
        world.call_signed(&body, case).await.refused(401, "unauthorized");
    }
    assert_eq!(world.server.count(STORED).await, 0);
    assert_eq!(world.call_signed(&body, Some(&right)).await.status, 200);
    assert_eq!(world.server.count(STORED).await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_same_message_three_times_gets_one_answer(db: PgPool) {
    let world = World::new(db);
    world.server.owner("03 000 001").await;
    for _ in 0..2 {
        world.receive("wamid.1", "9613000001", "1").await;
    }
    world.work().await;
    world.receive("wamid.1", "9613000001", "1").await;
    world.work().await;
    assert_eq!(world.sent.take().len(), 1);
    assert_eq!(world.server.count(TO_SEND).await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_call_it_cannot_use_is_taken_and_left(db: PgPool) {
    let world = World::new(db);
    for body in [
        "{}",
        "not json",
        r#"{"entry":[{"changes":[{"value":{"statuses":[{"id":"x"}]}}]}]}"#,
    ] {
        assert_eq!(world.call(body).await.status, 200, "or Meta sends it for days");
    }
    assert_eq!(world.server.count(STORED).await, 0);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn meta_can_check_that_the_address_is_ours(db: PgPool) {
    let world = World::new(db);
    let guest = world.server.guest();
    let ask = async |mode: &str, token: &str| {
        let token = token.replace(' ', "%20");
        let query = format!("hub.mode={mode}&hub.verify_token={token}&hub.challenge=0123");
        guest
            .open("GET", &format!("/webhook/whatsapp?{query}"), Body::empty())
            .await
    };
    let answer = ask("subscribe", VERIFY).await;
    assert_eq!(answer.status(), 200);
    assert!(
        answer.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/plain")
    );
    let text = axum::body::to_bytes(answer.into_body(), 100).await.unwrap();
    assert_eq!(&text[..], b"0123");
    for (mode, token) in [("subscribe", "wrong"), ("subscribe", ""), ("unsubscribe", VERIFY)] {
        assert_eq!(ask(mode, token).await.status(), 403);
    }
    guest.get("/webhook/whatsapp").await.refused(403, "forbidden");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn without_keys_there_is_no_webhook(db: PgPool) {
    let server = Server::new(db);
    let meta = server.guest();
    meta.get("/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=&hub.challenge=1")
        .await
        .refused(404, "not_found");
    meta.post("/webhook/whatsapp", json!({}))
        .await
        .refused(404, "not_found");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn what_people_wrote_is_not_kept(db: PgPool) {
    let world = World::new(db);
    world.server.owner("03 000 001").await;
    world.ask("9613000001", "1").await;
    let kept = "select (select count(*) from whatsapp_inbox where body <> '')
                + (select count(*) from whatsapp_outbox where message is not null)";
    assert_eq!(world.server.count(kept).await, 0);
    world.server.pass(std::time::Duration::from_secs(31 * 24 * 3600));
    world.whatsapp.tidy().await;
    assert_eq!(
        world.server.count(STORED).await + world.server.count(TO_SEND).await,
        0
    );
}

/// Meta signs the bytes it sends, whatever way it writes them, so what we would write in their place must not do.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_signature_is_over_the_bytes_as_they_came(db: PgPool) {
    let world = World::new(db);
    let plain = written("wamid.1", "9613000001", "مبارح");
    let escaped = plain.replace("مبارح", "\\u0645\\u0628\\u0627\\u0631\\u062d") + "\n";
    let same: serde_json::Value = serde_json::from_str(&escaped).unwrap();
    assert_eq!(same, serde_json::from_str::<serde_json::Value>(&plain).unwrap());
    let reply = world.call_signed(&escaped, Some(&signature(&plain))).await;
    reply.refused(401, "unauthorized");
    assert_eq!(world.call(&escaped).await.status, 200);
    let read = "select count(*) from whatsapp_inbox where body = 'مبارح'";
    assert_eq!(world.server.count(read).await, 1);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_call_that_is_too_big_or_too_deep_does_no_harm(db: PgPool) {
    let world = World::new(db);
    let big = written("wamid.1", "9613000001", &"1".repeat(3 << 20));
    world.call(&big).await.refused(413, "too_large");
    let deep = "[".repeat(1 << 20);
    assert_eq!(world.call(&deep).await.status, 200);
    assert_eq!(world.server.count(STORED).await, 0);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn many_messages_at_once_are_each_kept_once(db: PgPool) {
    let world = World::new(db);
    world.server.owner("03 000 001").await;
    let message = |n: usize| json!({ "from": "9613000001", "id": format!("wamid.{}", n % 50), "type": "text", "text": { "body": "٣" } });
    let messages: Vec<_> = (0..100).map(message).collect();
    let value = json!({ "metadata": { "phone_number_id": OUR_NUMBER }, "messages": messages });
    let body = json!({ "entry": [{ "changes": [{ "value": value }] }] }).to_string();
    let (a, b, c) = tokio::join!(world.call(&body), world.call(&body), world.call(&body));
    assert_eq!([a.status, b.status, c.status], [200; 3]);
    let (one, two) = (world.whatsapp.clone(), world.whatsapp.clone());
    tokio::join!(one.answer_questions(), two.answer_questions());
    tokio::join!(one.send_messages(), two.send_messages());
    assert_eq!(world.server.count(STORED).await, 50);
    assert_eq!(
        world.sent.take().len(),
        21,
        "20 answers in an hour, and that it is enough"
    );
}
