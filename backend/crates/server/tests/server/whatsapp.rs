//! WhatsApp in the real program: off without keys, and all the way to a Meta on this machine with them.
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use axum::extract::State;
use axum::{Json, Router};
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::support::{Mahalli, Settings};

const HANDSHAKE: &str =
    "/api/v1/webhook/whatsapp?hub.mode=subscribe&hub.verify_token=made-up-verify&hub.challenge=42";

/// `printf %s "$QUESTION" | openssl dgst -sha256 -hmac key`
const SIGNATURE: &str = "sha256=8a659b272d063ddfa5e9a3f45b8e0359ff7e7118633f32dc9c010db2357ba1bf";
const QUESTION: &str = r#"{"entry":[{"changes":[{"value":{"metadata":{"phone_number_id":"1000001"},"messages":[{"id":"wamid.a","from":"9613000001","type":"text","text":{"body":"1"}}]}}]}]}"#;

pub fn with_keys(settings: Settings) -> Settings {
    settings
        .set("WHATSAPP_PHONE_NUMBER_ID", "1000001")
        .set("WHATSAPP_PHONE_NUMBER", "+961 1 000 000")
        .set("WHATSAPP_TOKEN", "made-up-token")
        .set("WHATSAPP_APP_SECRET", "key")
        .set("WHATSAPP_VERIFY_TOKEN", "made-up-verify")
}

#[sqlx::test(migrations = false)]
async fn without_keys_the_webhook_is_not_there_and_no_job_runs(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    assert_eq!(server.get(HANDSHAKE).await.status(), 404);
    let reply = server.post("/api/v1/webhook/whatsapp", &json!({})).await;
    assert_eq!(reply.status(), 404);
    sqlx::query(
        "insert into whatsapp_inbox (id, phone, body, received_at, next_try_at)
         values ('a', '+9613000001', '1', now(), now())",
    )
    .execute(&db)
    .await
    .unwrap();
    tokio::time::sleep(Duration::from_millis(2500)).await;
    let waiting: i64 =
        sqlx::query_scalar("select count(*) from whatsapp_inbox where next_try_at is not null")
            .fetch_one(&db)
            .await
            .unwrap();
    assert_eq!(waiting, 1, "a job took it");
}

/// Starts a Meta that keeps what it gets, and takes `wait` to answer.
async fn fake_meta(wait: Duration) -> (String, Arc<Mutex<Vec<Value>>>) {
    let seen: Arc<Mutex<Vec<Value>>> = Arc::default();
    let take = async move |State(seen): State<Arc<Mutex<Vec<Value>>>>, Json(body): Json<Value>| {
        seen.lock().unwrap().push(body);
        tokio::time::sleep(wait).await;
        Json(json!({ "messages": [{ "id": "wamid.1" }] }))
    };
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let url = format!("http://{}", listener.local_addr().unwrap());
    let meta = Router::new().fallback(take).with_state(seen.clone());
    tokio::spawn(async move { axum::serve(listener, meta).await });
    (url, seen)
}

/// Sends the server one question as Meta does, and waits until something came to Meta.
async fn ask(server: &Mahalli, seen: &Mutex<Vec<Value>>) {
    let reply = server
        .request("POST", "/api/v1/webhook/whatsapp")
        .header("x-hub-signature-256", SIGNATURE)
        .body(QUESTION)
        .send()
        .await
        .unwrap();
    assert_eq!(reply.status(), 200);
    let start = Instant::now();
    while seen.lock().unwrap().is_empty() {
        assert!(start.elapsed() < Duration::from_secs(10), "nothing came");
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

#[sqlx::test(migrations = false)]
async fn a_question_is_answered_at_meta(db: PgPool) {
    let (url, seen) = fake_meta(Duration::ZERO).await;
    let settings = with_keys(Settings::of(&db)).set("WHATSAPP_API_URL", &url);
    let server = settings.start_ready().await;
    let handshake = server.get(HANDSHAKE).await;
    assert_eq!(handshake.status(), 200);
    assert_eq!(handshake.text().await.unwrap(), "42");
    ask(&server, &seen).await;
    assert_eq!(seen.lock().unwrap()[0]["to"], "9613000001");
}

/// More messages than the server has connections, and a Meta that never answers.
#[sqlx::test(migrations = false)]
async fn a_silent_meta_holds_up_nobody_else(db: PgPool) {
    let (url, seen) = fake_meta(Duration::from_secs(60)).await;
    let settings = with_keys(Settings::of(&db)).set("WHATSAPP_API_URL", &url);
    let server = settings.start_ready().await;
    sqlx::query(
        "insert into whatsapp_outbox (key, phone, message, created_at, next_try_at)
         select n::text, '+9613000001', '{\"kind\":\"text\",\"body\":\"x\"}', now(), now()
         from generate_series(1, 50) n",
    )
    .execute(&db)
    .await
    .unwrap();
    ask(&server, &seen).await;
    let start = Instant::now();
    server.sign_up("03 000 001").await;
    assert!(start.elapsed() < Duration::from_secs(2), "{:?}", start.elapsed());
}

#[test]
fn half_of_the_keys_is_a_mistake_that_is_named() {
    let settings = Settings::new("postgres://nobody@localhost/none")
        .set("WHATSAPP_TOKEN", "hush")
        .set("WHATSAPP_PHONE_NUMBER_ID", "not a number")
        .set("WHATSAPP_API_VERSION", "24");
    let output = settings.run();
    assert_eq!(output.status.code(), Some(1));
    let said = String::from_utf8(output.stderr).unwrap();
    for name in [
        "WHATSAPP_APP_SECRET",
        "WHATSAPP_VERIFY_TOKEN",
        "WHATSAPP_PHONE_NUMBER",
        "WHATSAPP_PHONE_NUMBER_ID",
        "WHATSAPP_API_VERSION",
    ] {
        assert!(
            said.contains(&format!("\n  {name}: ")),
            "{name} is missing in: {said}"
        );
    }
    assert!(!said.contains("hush"), "{said}");
}
