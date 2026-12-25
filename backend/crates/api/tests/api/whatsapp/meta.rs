//! A stand-in for Meta on this machine: it keeps each request and answers what the test says.
use std::collections::VecDeque;
use std::sync::{Arc, Mutex};
use std::time::Duration;

use axum::Json;
use axum::extract::{Request, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use mahalli_whatsapp::{MetaMessenger, MetaSettings};
use serde_json::{Value, json};

use super::world::OUR_NUMBER;

pub const TIMEOUT: Duration = Duration::from_millis(300);
const TOKEN: &str = "a made up access token";

#[derive(Clone, Copy)]
pub enum Answer {
    /// With this error code of Meta's.
    Refuse(u16, i64),
    RefuseFor(u16, &'static str),
    /// Later than we wait.
    Silence,
}

#[derive(Clone, Default)]
pub struct FakeMeta {
    /// What to answer first. After these it takes everything.
    answers: Arc<Mutex<VecDeque<Answer>>>,
    seen: Arc<Mutex<Vec<Seen>>>,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Seen {
    pub line: String,
    pub authorization: String,
    pub content_type: String,
    pub body: Value,
    pub taken: bool,
}

impl FakeMeta {
    /// Starts it and gives back what sends to it.
    pub async fn start(answers: &[Answer]) -> (Self, Arc<MetaMessenger>) {
        let meta = Self {
            answers: Arc::new(Mutex::new(answers.iter().copied().collect())),
            seen: Arc::default(),
        };
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let app = axum::Router::new().fallback(answer).with_state(meta.clone());
        tokio::spawn(async move { axum::serve(listener, app).await });
        (meta, Self::at(&address.to_string()))
    }

    /// What sends to a Meta at this address, whether one is there or not.
    pub fn at(address: &str) -> Arc<MetaMessenger> {
        let settings = MetaSettings {
            url: format!("http://{address}"),
            version: "v24.0".into(),
            sender_id: OUR_NUMBER.into(),
            token: TOKEN.into(),
            template: "daily_summary".into(),
            language: "ar".into(),
            timeout: TIMEOUT,
        };
        Arc::new(MetaMessenger::new(settings).unwrap())
    }

    pub fn seen(&self) -> Vec<Seen> {
        self.seen.lock().unwrap().clone()
    }

    pub fn taken(&self) -> usize {
        self.seen().iter().filter(|x| x.taken).count()
    }
}

async fn answer(State(meta): State<FakeMeta>, request: Request) -> Response {
    let (parts, body) = request.into_parts();
    let body = axum::body::to_bytes(body, 1 << 20).await.unwrap();
    let header = |name: &str| parts.headers[name].to_str().unwrap().to_owned();
    let answer = meta.answers.lock().unwrap().pop_front();
    meta.seen.lock().unwrap().push(Seen {
        line: format!("{} {}", parts.method, parts.uri),
        authorization: header("authorization"),
        content_type: header("content-type"),
        body: serde_json::from_slice(&body).unwrap(),
        taken: answer.is_none(),
    });
    let refuse = |status: u16, code: i64| {
        let error = json!({ "error": { "message": "(#1) no", "type": "OAuthException", "code": code } });
        (StatusCode::from_u16(status).unwrap(), Json(error)).into_response()
    };
    match answer {
        None => {
            let id = format!("wamid.{}", meta.taken());
            Json(json!({ "messaging_product": "whatsapp", "messages": [{ "id": id }] })).into_response()
        }
        Some(Answer::Refuse(status, code)) => refuse(status, code),
        Some(Answer::RefuseFor(status, seconds)) => {
            ([("retry-after", seconds)], refuse(status, 0)).into_response()
        }
        Some(Answer::Silence) => {
            tokio::time::sleep(TIMEOUT * 20).await;
            refuse(500, 0)
        }
    }
}
