//! `scripts/backup.sh` and `scripts/restore.sh`, run as a person runs them.
use std::fs;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Output};
use std::time::{Duration, SystemTime};

use mahalli_api::Auth;
use serde_json::{Value, json};
use sqlx::PgPool;
use sqlx::types::Uuid;

use crate::support::{Mahalli, Settings, url};
use crate::whatsapp::with_keys;

fn script(name: &str, argument: &Path, database_url: &str) -> Output {
    let scripts = Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../scripts");
    Command::new(scripts.join(name))
        .arg(argument)
        .env("DATABASE_URL", database_url)
        .output()
        .unwrap()
}

fn back_up(database_url: &str, folder: &Path) -> PathBuf {
    let output = script("backup.sh", folder, database_url);
    assert!(output.status.success(), "{output:?}");
    PathBuf::from(String::from_utf8(output.stdout).unwrap().trim())
}

fn files_in(folder: &Path) -> usize {
    fs::read_dir(folder).unwrap().count()
}

/// A second, empty database next to the one of the test.
struct Empty {
    name: String,
    url: String,
}

impl Empty {
    async fn next_to(db: &PgPool) -> Self {
        let name = format!("mahalli_restored_{}", Uuid::new_v4().simple());
        let url = format!("{}/{name}", url(db).rsplit_once('/').unwrap().0);
        let empty = Self { name, url };
        run(db, format!("create database \"{}\"", empty.name)).await;
        empty
    }

    async fn drop_from(&self, db: &PgPool) {
        run(
            db,
            format!("drop database if exists \"{}\" with (force)", self.name),
        )
        .await;
    }
}

async fn run(db: &PgPool, sql: String) {
    sqlx::query(sqlx::AssertSqlSafe(sql)).execute(db).await.unwrap();
}

/// Every table with its number of rows and a fingerprint of what is in them.
async fn tables(db: &PgPool) -> Vec<(String, i64, Option<String>)> {
    let names: Vec<String> =
        sqlx::query_scalar("select tablename::text from pg_tables where schemaname = 'public' order by 1")
            .fetch_all(db)
            .await
            .unwrap();
    let mut all = Vec::new();
    for name in names {
        let sql =
            format!("select count(*), md5(string_agg(t::text, '|' order by t::text)) from \"{name}\" t");
        let (rows, content) = sqlx::query_as(sqlx::AssertSqlSafe(sql))
            .fetch_one(db)
            .await
            .unwrap();
        all.push((name, rows, content));
    }
    all
}

/// On, so that its pages are there too, and with nobody at the address of Meta.
fn with_whatsapp(settings: Settings) -> Settings {
    with_keys(settings).set("WHATSAPP_API_URL", "http://127.0.0.1:9")
}

/// What the owner reads on every page that needs no id. New routes, the reports too, join by themselves.
async fn everything_the_owner_reads(server: &Mahalli, cookie: &str) -> Vec<(String, Value)> {
    let mut answers = Vec::new();
    for route in mahalli_api::routes().list() {
        if route.method != "GET" || route.auth != Auth::User || route.path.contains('{') {
            continue;
        }
        let path = format!("/api/v1{}?from=2026-01-01&to=2026-12-31", route.path);
        let reply = server.request("GET", &path).header("cookie", cookie);
        let reply = reply.send().await.unwrap();
        assert_eq!(reply.status(), 200, "{path}");
        let text = reply.text().await.unwrap();
        let body = serde_json::from_str(&text).unwrap_or(Value::String(text));
        answers.push((path, body));
    }
    assert!(answers.len() >= 3, "{answers:?}");
    answers
}

async fn a_shop_at_work(server: &Mahalli, db: &PgPool) -> String {
    let cookie = server.sign_up("03 000 001").await;
    let branch = json!({ "name": "الفرع التاني", "area": "صور", "rate": 89_500, "openU": 1, "openL": 2 });
    let created = server
        .request("POST", "/api/v1/branches")
        .header("cookie", &cookie);
    let created: Value = created.json(&branch).send().await.unwrap().json().await.unwrap();
    let user = json!({ "name": "علي", "role": "cashier", "pin": "1234", "branchIds": [created["id"]] });
    let user = server
        .request("POST", "/api/v1/users")
        .header("cookie", &cookie)
        .json(&user);
    assert_eq!(user.send().await.unwrap().status(), 201);
    sqlx::query(
        "insert into events (branch_id, seq, id, at, by_user, body)
         select b.id, 1000 + n, gen_random_uuid(), '2026-03-01'::timestamptz + n * interval '1 hour', u.id,
                jsonb_build_object('type', 'stockCounted', 'name', 'خبز \"أسمر\"', 'qty', n)
         from branches b, users u, generate_series(1, 300) n where u.role = 'owner'",
    )
    .execute(db)
    .await
    .unwrap();
    cookie
}

#[sqlx::test(migrations = false)]
async fn a_restored_backup_has_the_same_rows_and_gives_the_same_answers(db: PgPool) {
    let folder = tempfile::tempdir().unwrap();
    let server = with_whatsapp(Settings::of(&db)).start_ready().await;
    let cookie = a_shop_at_work(&server, &db).await;
    let before = everything_the_owner_reads(&server, &cookie).await;

    let file = back_up(&url(&db), folder.path());
    let mode = fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600, "others can read the backup");

    let empty = Empty::next_to(&db).await;
    let output = script("restore.sh", &file, &empty.url);
    assert!(output.status.success(), "{output:?}");
    let restored = PgPool::connect(&empty.url).await.unwrap();
    let rows = tables(&restored).await;
    assert_eq!(rows, tables(&db).await);
    assert!(rows.iter().any(|(name, n, _)| name == "events" && *n >= 600));

    let server = with_whatsapp(Settings::new(&empty.url)).start_ready().await;
    assert_eq!(everything_the_owner_reads(&server, &cookie).await, before);
    drop(server);
    restored.close().await;
    empty.drop_from(&db).await;
}

#[sqlx::test(migrations = false)]
async fn a_restore_never_writes_over_data(db: PgPool) {
    let folder = tempfile::tempdir().unwrap();
    let server = Settings::of(&db).start_ready().await;
    server.sign_up("03 000 001").await;
    let file = back_up(&url(&db), folder.path());
    server.sign_up("03 000 002").await;
    let before = tables(&db).await;

    let output = script("restore.sh", &file, &url(&db));
    assert!(!output.status.success());
    let said = String::from_utf8(output.stderr).unwrap();
    assert!(said.contains("not empty"), "{said}");
    assert_eq!(tables(&db).await, before);
}

#[sqlx::test(migrations = false)]
async fn a_broken_file_restores_nothing(db: PgPool) {
    let folder = tempfile::tempdir().unwrap();
    drop(Settings::of(&db).start_ready().await);
    let file = back_up(&url(&db), folder.path());
    let bytes = fs::read(&file).unwrap();
    fs::write(&file, &bytes[..bytes.len() / 2]).unwrap();

    let empty = Empty::next_to(&db).await;
    let output = script("restore.sh", &file, &empty.url);
    assert!(!output.status.success());
    let restored = PgPool::connect(&empty.url).await.unwrap();
    assert_eq!(tables(&restored).await, []);
    restored.close().await;
    empty.drop_from(&db).await;
}

fn make_old(file: &Path, days: u64) {
    let then = SystemTime::now() - Duration::from_secs(days * 24 * 60 * 60);
    let file = fs::File::options().write(true).open(file).unwrap();
    file.set_modified(then).unwrap();
}

#[sqlx::test(migrations = false)]
async fn old_backups_go_only_after_a_new_one_is_made(db: PgPool) {
    let folder = tempfile::tempdir().unwrap();
    let [old, recent, other] = ["mahalli-old.dump", "mahalli-recent.dump", "notes.txt"].map(|name| {
        let file = folder.path().join(name);
        fs::write(&file, "x").unwrap();
        file
    });
    make_old(&old, 40);
    make_old(&other, 40);
    make_old(&recent, 10);

    let failed = script(
        "backup.sh",
        folder.path(),
        "postgres://nobody@127.0.0.1:1/nothing",
    );
    assert!(!failed.status.success());
    assert_eq!(files_in(folder.path()), 3, "a failed backup changed the folder");

    let new = back_up(&url(&db), folder.path());
    assert!(new.exists() && recent.exists() && other.exists() && !old.exists());
}
