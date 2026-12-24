//! Starts the program and talks to it.
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::net::SocketAddr;
use std::path::Path;
use std::process::{Child, Command, ExitStatus, Output, Stdio};
use std::sync::{Arc, LazyLock, Mutex};
use std::thread;
use std::time::{Duration, Instant};

use reqwest::{Client, RequestBuilder, Response, redirect};
use serde_json::{Value, json};
use sqlx::types::Uuid;
use sqlx::{PgPool, Postgres, Transaction};
use tempfile::TempDir;

/// Made anew for each run, so no password is written in the code.
pub static PASSWORD: LazyLock<String> = LazyLock::new(made_up);
static WRONG: LazyLock<String> = LazyLock::new(made_up);

const PATIENCE: Duration = Duration::from_secs(20);

fn made_up() -> String {
    Uuid::new_v4().simple().to_string()
}

/// The settings to start with. What is not set here is not set at all.
pub struct Settings(HashMap<&'static str, String>);

impl Settings {
    pub fn new(database_url: &str) -> Self {
        let ours = [
            ("DATABASE_URL", database_url),
            ("LISTEN", "127.0.0.1:0"),
            ("INTERNAL_LISTEN", "127.0.0.1:0"),
        ];
        Self(ours.map(|(name, value)| (name, value.to_owned())).into())
    }

    pub fn of(db: &PgPool) -> Self {
        Self::new(&url(db))
    }

    pub fn set(mut self, name: &'static str, value: &str) -> Self {
        self.0.insert(name, value.to_owned());
        self
    }

    pub fn without(mut self, name: &str) -> Self {
        self.0.remove(name);
        self
    }

    fn command(&self) -> Command {
        let mut command = Command::new(env!("CARGO_BIN_EXE_mahalli"));
        command.env_clear().envs(&self.0);
        command
    }

    /// For settings that the program must refuse.
    pub fn run(&self) -> Output {
        self.command().output().unwrap()
    }

    pub fn start(&self) -> Mahalli {
        let mut child = self
            .command()
            .stdout(Stdio::piped())
            .stderr(Stdio::inherit())
            .spawn()
            .unwrap();
        let logs = Logs::follow(child.stdout.take().unwrap());
        let listening = logs.wait_for("listening");
        let address =
            |name: &str| -> SocketAddr { listening["fields"][name].as_str().unwrap().parse().unwrap() };
        Mahalli {
            public: address("public"),
            internal: address("internal"),
            http: Client::builder()
                .redirect(redirect::Policy::none())
                .no_proxy()
                .timeout(PATIENCE)
                .build()
                .unwrap(),
            child,
            logs,
        }
    }

    pub async fn start_ready(&self) -> Mahalli {
        let server = self.start();
        server.wait_until(200, "/readyz").await;
        server
    }
}

/// The address of the test's own database.
pub fn url(db: &PgPool) -> String {
    let options = db.connect_options();
    let server = std::env::var("DATABASE_URL").unwrap();
    let (server, _) = server.rsplit_once('/').unwrap();
    format!("{server}/{}", options.get_database().unwrap())
}

/// Until `calls` queries wait for a lock that the test holds.
pub async fn wait_for_blocked(db: &PgPool, calls: i64) {
    let blocked = "select count(*) from pg_locks where not granted
                   and database = (select oid from pg_database where datname = current_database())";
    while sqlx::query_scalar::<_, i64>(blocked).fetch_one(db).await.unwrap() < calls {
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}

/// Holds up every login until the transaction ends.
pub async fn hold_up_logins(db: &PgPool) -> Transaction<'static, Postgres> {
    let mut lock = db.begin().await.unwrap();
    sqlx::query("lock table login_attempts in access exclusive mode")
        .execute(&mut *lock)
        .await
        .unwrap();
    lock
}

pub struct Mahalli {
    pub public: SocketAddr,
    pub internal: SocketAddr,
    pub http: Client,
    pub logs: Logs,
    child: Child,
}

impl Mahalli {
    pub fn request(&self, method: &str, path: &str) -> RequestBuilder {
        let url = format!("http://{}{path}", self.public);
        self.http
            .request(method.parse().unwrap(), url)
            .header("x-mahalli", "1")
    }

    pub async fn get(&self, path: &str) -> Response {
        self.request("GET", path).send().await.unwrap()
    }

    pub async fn get_internal(&self, path: &str) -> Response {
        let url = format!("http://{}{path}", self.internal);
        self.http.get(url).send().await.unwrap()
    }

    pub async fn post(&self, path: &str, body: &Value) -> Response {
        self.request("POST", path).json(body).send().await.unwrap()
    }

    /// Opens an account and gives back the cookie of its owner.
    pub async fn sign_up(&self, phone: &str) -> String {
        let branch = json!({ "name": "الفرع", "area": "صيدا", "rate": 89_500, "openU": 5_000, "openL": 0 });
        let body = json!({
            "account": "دكان الحي", "name": "سامي", "phone": phone, "password": *PASSWORD, "branch": branch,
        });
        let reply = self.post("/api/v1/signup", &body).await;
        assert_eq!(reply.status(), 201);
        let cookie = reply.headers()["set-cookie"].to_str().unwrap();
        cookie.split(';').next().unwrap().to_owned()
    }

    pub fn wrong_login(&self, phone: &str) -> RequestBuilder {
        self.request("POST", "/api/v1/login")
            .json(&json!({ "phone": phone, "password": *WRONG }))
    }

    pub async fn wait_until(&self, status: u16, path: &str) {
        let start = Instant::now();
        while self.get(path).await.status() != status {
            assert!(start.elapsed() < PATIENCE, "{path} never answered {status}");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }

    /// What Docker and a person at a terminal send to stop it.
    pub fn ask_to_stop(&self) {
        let pid = self.child.id().to_string();
        assert!(
            Command::new("kill")
                .args(["-TERM", &pid])
                .status()
                .unwrap()
                .success()
        );
    }

    pub fn is_running(&mut self) -> bool {
        self.child.try_wait().unwrap().is_none()
    }

    pub async fn wait_for_end(&mut self) -> ExitStatus {
        let start = Instant::now();
        loop {
            if let Some(status) = self.child.try_wait().unwrap() {
                return status;
            }
            assert!(start.elapsed() < PATIENCE, "it never ended");
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
    }
}

impl Drop for Mahalli {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Every line the program wrote so far. Each must be JSON.
#[derive(Clone)]
pub struct Logs(Arc<Mutex<Vec<Value>>>);

impl Logs {
    fn follow(output: impl Read + Send + 'static) -> Self {
        let lines = Arc::new(Mutex::new(Vec::new()));
        let kept = lines.clone();
        thread::spawn(move || {
            for line in BufReader::new(output).lines().map_while(Result::ok) {
                let json = serde_json::from_str(&line).unwrap_or(json!({ "not json": line }));
                kept.lock().unwrap().push(json);
            }
        });
        Self(lines)
    }

    pub fn all(&self) -> Vec<Value> {
        self.0.lock().unwrap().clone()
    }

    pub fn wait_for(&self, message: &str) -> Value {
        self.wait_until(|line| line["fields"]["message"] == message)
    }

    pub fn wait_until(&self, is_it: impl Fn(&Value) -> bool) -> Value {
        let start = Instant::now();
        loop {
            if let Some(line) = self.all().into_iter().find(&is_it) {
                return line;
            }
            assert!(start.elapsed() < PATIENCE, "never logged: {:#?}", self.all());
            thread::sleep(Duration::from_millis(10));
        }
    }
}

pub const SCRIPT: &str = "assets/index-abc123.js";

/// A small stand-in for `web/dist`, so these tests do not need the web app to be built.
pub fn web_files() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let code = "console.log('mahalli');".repeat(200);
    let files = [
        (
            "index.html",
            "<!doctype html><title>محلّي</title><div id=root></div>",
        ),
        ("sw.js", "// service worker"),
        ("manifest.webmanifest", "{}"),
        ("favicon-32.png", "png"),
        ("fonts/ReadexPro-arabic-400.woff2", "woff2"),
        (SCRIPT, &code),
    ];
    for (name, content) in files {
        write(&dir.path().join(name), content);
    }
    dir
}

pub fn write(path: &Path, content: &str) {
    fs::create_dir_all(path.parent().unwrap()).unwrap();
    fs::write(path, content).unwrap();
}
