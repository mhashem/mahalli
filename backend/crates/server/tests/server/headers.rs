use reqwest::Response;
use sqlx::PgPool;

use crate::support::{SCRIPT, Settings, web_files};

fn header<'a>(reply: &'a Response, name: &str) -> &'a str {
    reply.headers().get(name).map_or("", |v| v.to_str().unwrap())
}

fn policy<'a>(reply: &'a Response, part: &str) -> &'a str {
    let mut parts = header(reply, "content-security-policy").split("; ");
    parts
        .find_map(|p| p.strip_prefix(part)?.strip_prefix(' '))
        .unwrap_or("")
}

#[sqlx::test(migrations = false)]
async fn every_answer_has_the_security_headers(db: PgPool) {
    let web = web_files();
    let settings = Settings::of(&db)
        .set("WEB_DIR", web.path().to_str().unwrap())
        .set("PUBLIC_URL", "https://mahalli.example");
    let server = settings.start_ready().await;
    let script = format!("/{SCRIPT}");
    for (path, status) in [
        ("/", 200),
        ("/owner/reports", 200),
        (&*script, 200),
        ("/assets/gone.js", 404),
        ("/api/v1/me", 401),
        ("/api/v1/nothing", 404),
        ("/healthz", 200),
    ] {
        let reply = server.get(path).await;
        assert_eq!(reply.status(), status, "{path}");
        assert_eq!(policy(&reply, "default-src"), "'self'", "{path}");
        assert_eq!(policy(&reply, "script-src"), "'self'", "{path}");
        assert_eq!(policy(&reply, "frame-ancestors"), "'none'", "{path}");
        assert_eq!(policy(&reply, "object-src"), "'none'", "{path}");
        assert_eq!(policy(&reply, "base-uri"), "'none'", "{path}");
        assert!(
            !header(&reply, "content-security-policy").contains("unsafe"),
            "{path}"
        );
        assert_eq!(header(&reply, "x-content-type-options"), "nosniff", "{path}");
        assert_eq!(header(&reply, "referrer-policy"), "no-referrer", "{path}");
        assert!(
            header(&reply, "strict-transport-security").starts_with("max-age=31536000"),
            "{path}"
        );
    }
}

/// Over plain http a browser ignores it, and on localhost it would break other projects.
#[sqlx::test(migrations = false)]
async fn hsts_is_only_for_https(db: PgPool) {
    for settings in [
        Settings::of(&db),
        Settings::of(&db).set("PUBLIC_URL", "http://localhost:8080"),
    ] {
        let server = settings.start_ready().await;
        assert_eq!(
            header(&server.get("/healthz").await, "strict-transport-security"),
            ""
        );
    }
}

#[sqlx::test(migrations = false)]
async fn answers_of_the_api_are_never_kept(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    let cookie = server.sign_up("03 000 001").await;
    let me = server.request("GET", "/api/v1/me").header("cookie", cookie);
    let me = me.send().await.unwrap();
    assert_eq!(me.status(), 200);
    assert_eq!(header(&me, "cache-control"), "no-store");
}

#[sqlx::test(migrations = false)]
async fn a_body_over_two_megabytes_is_refused_in_our_shape(db: PgPool) {
    let server = Settings::of(&db).start_ready().await;
    let request = server
        .request("POST", "/api/v1/login")
        .header("content-type", "application/json");
    let reply = request
        .body(vec![b' '; 2 * 1024 * 1024 + 1])
        .send()
        .await
        .unwrap();
    assert_eq!(reply.status(), 413);
    let body: serde_json::Value = reply.json().await.unwrap();
    assert_eq!(body["error"]["code"], "too_large");
}
