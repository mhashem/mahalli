//! What every API test starts from: a server with a clock we move by hand, and clients that call it.
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::sync::{Arc, LazyLock, Mutex};
use std::time::Duration;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, Request, header};
use axum::response::Response;
use mahalli_api::{AppState, Clock, WhatsApp};
use mahalli_whatsapp::{Assistant, Messenger};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::OffsetDateTime;
use time::macros::datetime;
use tower::ServiceExt;

/// Made anew for each run, so no password is written in the code.
pub static PASSWORD: LazyLock<String> = LazyLock::new(made_up);
pub static WRONG: LazyLock<String> = LazyLock::new(made_up);
/// What a password is changed to.
pub static NEXT: LazyLock<String> = LazyLock::new(made_up);

pub const ADMIN_PHONE: &str = "03 900 001";

const START: OffsetDateTime = datetime!(2026-01-01 08:00 UTC);

fn made_up() -> String {
    hex::encode(rand::random::<[u8; 12]>())
}

pub struct Server {
    router: Router,
    now: Arc<Mutex<OffsetDateTime>>,
    pub db: PgPool,
}

impl Server {
    pub fn new(db: PgPool) -> Self {
        let now = Arc::new(Mutex::new(START));
        let state = Self::state(&db, &now);
        Self {
            router: mahalli_api::app(state),
            now,
            db,
        }
    }

    fn state(db: &PgPool, now: &Arc<Mutex<OffsetDateTime>>) -> AppState {
        let now = now.clone();
        AppState {
            db: db.clone(),
            clock: Clock::new(move || *now.lock().unwrap()),
            behind_proxy: false,
            whatsapp: None,
        }
    }

    /// The same server with its own routes, to test an extractor alone.
    pub fn with_router(self, build: impl FnOnce(AppState) -> Router) -> Self {
        let state = Self::state(&self.db, &self.now);
        Self {
            router: build(state),
            ..self
        }
    }

    pub fn behind_proxy(self) -> Self {
        self.with_router(|state| {
            mahalli_api::app(AppState {
                behind_proxy: true,
                ..state
            })
        })
    }

    /// WhatsApp with the clock and the database of this server.
    pub fn whatsapp(
        &self,
        messenger: Arc<dyn Messenger>,
        assistant: Option<Arc<dyn Assistant>>,
    ) -> WhatsApp {
        let state = Self::state(&self.db, &self.now);
        WhatsApp::new(state.db, state.clock, crate::whatsapp::keys(), messenger, assistant)
    }

    pub fn with_whatsapp(self, whatsapp: WhatsApp) -> Self {
        self.with_router(|state| {
            mahalli_api::app(AppState {
                whatsapp: Some(whatsapp),
                ..state
            })
        })
    }

    pub fn pass(&self, time: Duration) {
        *self.now.lock().unwrap() += time;
    }

    pub fn now_ms(&self) -> i64 {
        let now = *self.now.lock().unwrap();
        i64::try_from(now.unix_timestamp_nanos() / 1_000_000).unwrap()
    }

    pub fn guest(&self) -> Client<'_> {
        Client {
            server: self,
            headers: vec![("x-mahalli", "1".into())],
            address: Ipv4Addr::LOCALHOST.into(),
        }
    }

    /// Opens an account and stays signed in as its owner.
    pub async fn owner(&self, phone: &str) -> Client<'_> {
        let reply = self.guest().post("/signup", signup(phone)).await;
        assert_eq!(reply.status, 201, "{}", reply.body);
        self.guest().with_cookie(&reply)
    }

    pub async fn sign_in(&self, phone: &str, password: &str) -> Client<'_> {
        let reply = self.guest().login(phone, password).await;
        assert_eq!(reply.status, 200, "{}", reply.body);
        self.guest().with_cookie(&reply)
    }

    /// Makes a platform admin and signs them in.
    pub async fn admin(&self) -> Client<'_> {
        mahalli_api::create_admin(&self.db, "نور", ADMIN_PHONE, &PASSWORD)
            .await
            .unwrap();
        let reply = self.guest().admin_login(ADMIN_PHONE, &PASSWORD).await;
        assert_eq!(reply.status, 200, "{}", reply.body);
        self.guest().with_cookie(&reply)
    }

    /// Keeps admins signed in through a test that passes months.
    pub async fn admins_stay(&self) {
        self.run("update admin_sessions set expires_at = '2030-01-01'")
            .await;
    }

    pub async fn run(&self, sql: &'static str) {
        sqlx::raw_sql(sql).execute(&self.db).await.unwrap();
    }

    pub async fn count(&self, sql: &'static str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(&self.db).await.unwrap()
    }
}

pub fn signup(phone: &str) -> Value {
    json!({
        "account": "دكان الحي", "name": "سامي", "phone": phone, "password": *PASSWORD,
        "branch": branch("الفرع الأول"),
    })
}

pub fn branch(name: &str) -> Value {
    json!({ "name": name, "area": "صيدا", "rate": 89_500, "openU": 5_000, "openL": 2_000_000 })
}

pub fn manager(phone: &str, branches: &[&str]) -> Value {
    json!({ "name": "رنا", "role": "manager", "phone": phone, "password": *PASSWORD, "branchIds": branches })
}

pub fn cashier(branches: &[&str]) -> Value {
    json!({ "name": "علي", "role": "cashier", "pin": "1234", "branchIds": branches })
}

#[derive(Clone)]
pub struct Client<'a> {
    server: &'a Server,
    headers: Vec<(&'static str, String)>,
    address: IpAddr,
}

impl Client<'_> {
    pub fn with_cookie(self, reply: &Reply) -> Self {
        let cookie = reply.headers[header::SET_COOKIE].to_str().unwrap();
        let pair = cookie.split(';').next().unwrap().to_owned();
        self.with_header("cookie", &pair)
    }

    pub fn with_header(mut self, name: &'static str, value: &str) -> Self {
        self.headers.push((name, value.to_owned()));
        self
    }

    pub fn without_header(mut self, name: &str) -> Self {
        self.headers.retain(|(n, _)| *n != name);
        self
    }

    pub fn at_address(mut self, address: &str) -> Self {
        self.address = address.parse().unwrap();
        self
    }

    pub async fn get(&self, path: &str) -> Reply {
        self.send("GET", path, Body::empty()).await
    }

    pub async fn post(&self, path: &str, body: Value) -> Reply {
        self.call("POST", path, &body).await
    }

    pub async fn patch(&self, path: &str, body: Value) -> Reply {
        self.call("PATCH", path, &body).await
    }

    pub async fn delete(&self, path: &str) -> Reply {
        self.send("DELETE", path, Body::empty()).await
    }

    pub async fn login(&self, phone: &str, password: &str) -> Reply {
        self.post("/login", json!({ "phone": phone, "password": password }))
            .await
    }

    pub async fn admin_login(&self, phone: &str, password: &str) -> Reply {
        self.post("/admin/login", json!({ "phone": phone, "password": password }))
            .await
    }

    /// The account this owner has.
    pub async fn account(&self) -> String {
        self.get("/me").await.id_at("/account/id")
    }

    pub async fn call(&self, method: &str, path: &str, body: &Value) -> Reply {
        self.send(method, path, Body::from(body.to_string())).await
    }

    pub async fn send(&self, method: &str, path: &str, body: Body) -> Reply {
        let (parts, body) = self.open(method, path, body).await.into_parts();
        let bytes = to_bytes(body, usize::MAX).await.unwrap();
        let body = if bytes.is_empty() {
            Value::Null
        } else {
            // A file is given as its text.
            serde_json::from_slice(&bytes).unwrap_or_else(|_| String::from_utf8(bytes.into()).unwrap().into())
        };
        Reply {
            status: parts.status.as_u16(),
            headers: parts.headers,
            body,
        }
    }

    /// The answer before its body is read.
    pub async fn open(&self, method: &str, path: &str, body: Body) -> Response {
        let mut request = Request::builder().method(method).uri(format!("/api/v1{path}"));
        for (name, value) in &self.headers {
            request = request.header(*name, value);
        }
        let request = request
            .header(header::CONTENT_TYPE, "application/json")
            .extension(ConnectInfo(SocketAddr::new(self.address, 1)))
            .body(body)
            .unwrap();
        self.server.router.clone().oneshot(request).await.unwrap()
    }

    /// The id of the first branch this user sees.
    pub async fn first_branch(&self) -> String {
        self.get("/me").await.id_at("/branches/0/id")
    }

    /// Creates something and gives back its id.
    pub async fn create(&self, path: &str, body: Value) -> String {
        let reply = self.post(path, body).await;
        assert_eq!(reply.status, 201, "{}", reply.body);
        reply.id_at("/id")
    }

    /// Enrols a till and gives back its id and token.
    pub async fn enrol(&self, branch: &str) -> (String, String) {
        let reply = self
            .post(
                &format!("/branches/{branch}/devices"),
                json!({ "name": "الكاسة" }),
            )
            .await;
        assert_eq!(reply.status, 201, "{}", reply.body);
        (reply.id_at("/device/id"), reply.id_at("/token"))
    }
}

#[derive(Debug)]
pub struct Reply {
    pub status: u16,
    pub headers: HeaderMap,
    pub body: Value,
}

impl Reply {
    pub fn id_at(&self, pointer: &str) -> String {
        self.body
            .pointer(pointer)
            .and_then(Value::as_str)
            .unwrap()
            .to_owned()
    }

    /// Fails unless this is the refusal named by `code`, in the shape every error has.
    #[track_caller]
    pub fn refused(&self, status: u16, code: &str) {
        assert_eq!(
            (self.status, &self.body["error"]["code"]),
            (status, &json!(code)),
            "{}",
            self.body
        );
        assert!(
            self.body["error"]["message"]
                .as_str()
                .is_some_and(|m| !m.is_empty())
        );
    }
}
