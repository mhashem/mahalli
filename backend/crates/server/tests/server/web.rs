//! The web app as the server gives it out.
use sqlx::PgPool;
use tempfile::TempDir;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpStream;

use crate::support::{Mahalli, SCRIPT, Settings, web_files, write};

async fn start(db: &PgPool, web: &TempDir) -> Mahalli {
    Settings::of(db)
        .set("WEB_DIR", web.path().to_str().unwrap())
        .start_ready()
        .await
}

async fn kept(server: &Mahalli, path: &str) -> String {
    let reply = server.get(path).await;
    assert_eq!(reply.status(), 200, "{path}");
    reply.headers()["cache-control"].to_str().unwrap().to_owned()
}

#[sqlx::test(migrations = false)]
async fn every_door_gives_the_page(db: PgPool) {
    let web = web_files();
    let server = start(&db, &web).await;
    for path in [
        "/",
        "/owner",
        "/owner/reports/today",
        "/admin",
        "/admin/shops",
        "/stock",
    ] {
        let reply = server.get(path).await;
        assert_eq!(reply.status(), 200, "{path}");
        assert_eq!(reply.headers()["content-type"], "text/html", "{path}");
        assert_eq!(reply.headers()["cache-control"], "no-cache", "{path}");
        assert!(reply.text().await.unwrap().contains("id=root"), "{path}");
    }
}

/// A page in place of a script would break the app in a way nobody understands.
#[sqlx::test(migrations = false)]
async fn a_missing_file_is_not_the_page(db: PgPool) {
    let web = web_files();
    let server = start(&db, &web).await;
    for path in [
        "/assets/index-old.js",
        "/assets/owner/none",
        "/robots.txt",
        "/api",
        "/api/v2/me",
    ] {
        let reply = server.get(path).await;
        assert_eq!(reply.status(), 404, "{path}");
        assert_eq!(reply.headers()["cache-control"], "no-store", "{path}");
        assert!(!reply.text().await.unwrap().contains("id=root"), "{path}");
    }
}

/// Files with a hash in their name never change. The others must be asked for again after an update.
#[sqlx::test(migrations = false)]
async fn only_files_that_never_change_are_kept_for_long(db: PgPool) {
    let web = web_files();
    let server = start(&db, &web).await;
    let forever = "public, max-age=31536000, immutable";
    assert_eq!(kept(&server, &format!("/{SCRIPT}")).await, forever);
    for path in [
        "/sw.js",
        "/index.html",
        "/manifest.webmanifest",
        "/favicon-32.png",
    ] {
        assert_eq!(kept(&server, path).await, "no-cache", "{path}");
    }
}

#[sqlx::test(migrations = false)]
async fn a_page_the_browser_has_is_not_sent_again_until_it_changes(db: PgPool) {
    let web = web_files();
    let server = start(&db, &web).await;
    let first = server.get("/owner").await;
    let tag = first.headers()["etag"].clone();
    let again = || {
        server
            .request("GET", "/owner")
            .header("if-none-match", tag.clone())
            .send()
    };
    assert_eq!(again().await.unwrap().status(), 304);
    write(&web.path().join("index.html"), "<title>another release</title>");
    assert_eq!(again().await.unwrap().status(), 200);
}

#[sqlx::test(migrations = false)]
async fn text_is_compressed_and_fonts_are_not(db: PgPool) {
    let web = web_files();
    let server = start(&db, &web).await;
    let raw = |path: String| {
        let request = reqwest::Client::builder().no_gzip().no_brotli().no_proxy();
        let url = format!("http://{}{path}", server.public);
        request
            .build()
            .unwrap()
            .get(url)
            .header("accept-encoding", "gzip, br")
            .send()
    };
    let script = raw(format!("/{SCRIPT}")).await.unwrap();
    assert_eq!(script.headers()["content-encoding"], "br");
    assert!(script.bytes().await.unwrap().len() < 500);
    write(
        &web.path().join("fonts/ReadexPro-arabic-400.woff2"),
        &"woff2".repeat(100),
    );
    let font = raw("/fonts/ReadexPro-arabic-400.woff2".into()).await.unwrap();
    assert!(!font.headers().contains_key("content-encoding"));
}

#[sqlx::test(migrations = false)]
async fn no_path_leads_out_of_the_folder(db: PgPool) {
    let outside = tempfile::tempdir().unwrap();
    write(&outside.path().join("secret.txt"), "hush");
    let web = TempDir::new_in(outside.path()).unwrap();
    write(&web.path().join("index.html"), "<title>page</title>");
    let server = start(&db, &web).await;
    for path in [
        "/../secret.txt",
        "/%2e%2e/secret.txt",
        "/..%2fsecret.txt",
        "/%2e%2e%2fsecret.txt",
        "//../secret.txt",
        "/..\\secret.txt",
    ] {
        let reply = send_as_it_is(&server, path).await;
        assert!(!reply.contains("hush"), "{path}: {reply}");
    }
}

/// A client library would tidy the path up before it sends it.
async fn send_as_it_is(server: &Mahalli, path: &str) -> String {
    let mut stream = TcpStream::connect(server.public).await.unwrap();
    let request = format!("GET {path} HTTP/1.1\r\nHost: shop\r\nConnection: close\r\n\r\n");
    stream.write_all(request.as_bytes()).await.unwrap();
    let mut reply = Vec::new();
    stream.read_to_end(&mut reply).await.unwrap();
    String::from_utf8_lossy(&reply).into_owned()
}
