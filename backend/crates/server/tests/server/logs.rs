use serde_json::json;
use sqlx::PgPool;

use crate::support::{PASSWORD, Settings};

#[sqlx::test(migrations = false)]
async fn an_answer_can_be_found_in_the_logs(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    // What the caller calls it is not used: it could be anything, or someone else's.
    let request = server.request("GET", "/api/v1/me").header("x-request-id", "mine");
    let reply = request.send().await.unwrap();
    let id = reply.headers()["x-request-id"].to_str().unwrap();
    assert_ne!(id, "mine");

    let line = server.logs.wait_until(|line| line["span"]["id"] == *id);
    assert_eq!(line["fields"]["message"], "answered");
    assert_eq!(line["span"]["method"], "GET");
    assert_eq!(line["span"]["route"], "/api/v1/me");
    assert_eq!(line["fields"]["status"], 401);
    assert!(line["fields"]["ms"].is_u64());
}

#[sqlx::test(migrations = false)]
async fn logs_are_json_and_hold_nothing_personal(db: PgPool) {
    let settings = Settings::of(&db).set("TRUSTED_PROXIES", "127.0.0.1");
    let mut server = settings.start_ready().await;
    let cookie = server.sign_up("03 777 123").await;
    let token = cookie.split_once('=').unwrap().1.to_owned();
    server.wrong_login("03 777 123").send().await.unwrap();
    for path in ["/api/v1/me?q=03777123", "/03777123", "/api/v1/devices/03777123"] {
        let request = server
            .request("GET", path)
            .header("cookie", &cookie)
            .header("x-forwarded-for", "192.0.2.77")
            .header("user-agent", "agent-of-samy");
        request.send().await.unwrap();
    }
    // A failure inside a handler is where a careless message would show values.
    sqlx::query("drop table audit cascade")
        .execute(&db)
        .await
        .unwrap();
    let user = json!({ "name": "سامي", "role": "cashier", "pin": "4321", "branchIds": [] });
    let failed = server
        .request("POST", "/api/v1/users")
        .header("cookie", &cookie)
        .json(&user);
    assert_eq!(failed.send().await.unwrap().status(), 500);

    server.ask_to_stop();
    server.wait_for_end().await;
    server.logs.wait_for("stopped");
    let lines = server.logs.all();
    assert!(lines.iter().all(|l| l.get("not json").is_none()), "{lines:#?}");
    assert!(lines.iter().any(|l| l["level"] == "ERROR"), "{lines:#?}");
    let text = json!(lines).to_string();
    for personal in [
        "777123",
        "777 123",
        "سامي",
        "دكان",
        &token,
        &PASSWORD,
        "192.0.2.77",
        "agent-of-samy",
    ] {
        assert!(!text.contains(personal), "{personal} is in the logs: {text}");
    }
}
