use std::process::Command;

use sqlx::PgPool;

use crate::support::{Settings, web_files};

#[sqlx::test(migrations = false)]
async fn metrics_are_only_on_the_internal_port(db: PgPool) {
    let web = web_files();
    let settings = Settings::of(&db).set("WEB_DIR", web.path().to_str().unwrap());
    let server = settings.start_ready().await;
    server.get("/api/v1/me").await;

    let inside = server.get_internal("/metrics").await;
    assert_eq!(inside.status(), 200);
    assert!(
        inside.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/plain")
    );
    let text = inside.text().await.unwrap();
    assert!(text.contains("# TYPE http_requests_total counter"), "{text}");
    let line = "http_requests_total{method=\"GET\",route=\"/api/v1/me\",status=\"401\"} 1";
    assert!(text.contains(line), "{text}");
    assert!(text.contains("http_request_seconds_bucket{"), "{text}");
    assert!(text.contains("database_up 1"), "{text}");

    let outside = server.get("/metrics").await.text().await.unwrap();
    assert!(!outside.contains("http_requests"), "{outside}");
}

/// Each new label is memory that is never given back, so callers must not be able to make them.
#[sqlx::test(migrations = false)]
async fn callers_cannot_make_labels(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    for n in 0..5 {
        server.get(&format!("/made-up-{n}")).await;
        server.get(&format!("/api/v1/made-up-{n}")).await;
        server.get(&format!("/api/v1/branches/made-up-{n}/devices")).await;
        server
            .request(&format!("MADEUP{n}"), "/api/v1/me")
            .send()
            .await
            .unwrap();
    }
    let text = server.get_internal("/metrics").await.text().await.unwrap();
    let made_up = |l: &&str| l.to_lowercase().contains("made-up") || l.contains("MADEUP");
    assert_eq!(text.lines().find(made_up), None);
}

/// The image has no shell and no curl, so the program asks itself.
#[sqlx::test(migrations = false)]
async fn the_program_can_check_on_itself(db: PgPool) {
    let mut server = Settings::of(&db).start_ready().await;
    let internal = server.internal.to_string();
    let check = move || {
        Command::new(env!("CARGO_BIN_EXE_mahalli"))
            .arg("health")
            .env_clear()
            .env("INTERNAL_LISTEN", &internal)
            .output()
            .unwrap()
            .status
            .code()
    };
    assert_eq!(check(), Some(0));
    server.ask_to_stop();
    server.wait_for_end().await;
    assert_eq!(check(), Some(1));
}
