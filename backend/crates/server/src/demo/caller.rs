//! Calls the API inside this process, as the portal and a till would over the network.
use std::net::SocketAddr;

use anyhow::{Context, bail};
use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::ConnectInfo;
use axum::http::{HeaderMap, Request, header};
use mahalli_api::AppState;
use mahalli_domain::event::ShopEvent;
use serde_json::{Value, json};
use tower::ServiceExt;

/// What the API takes in one call.
const MOST_EVENTS: usize = 500;

pub struct Portal {
    app: Router,
    cookie: String,
}

impl Portal {
    /// Opens the account and stays signed in as its owner. Also gives what the answer says.
    pub async fn sign_up(state: AppState, body: &Value) -> anyhow::Result<(Self, Value)> {
        let app = mahalli_api::app(state);
        let (headers, me) = call(&app, "POST", "/signup", ("x-mahalli", "1"), body).await?;
        let cookie = headers.get(header::SET_COOKIE).context("no session")?.to_str()?;
        let cookie = cookie.split(';').next().unwrap_or_default().to_owned();
        Ok((Self { app, cookie }, me))
    }

    pub async fn post(&self, path: &str, body: &Value) -> anyhow::Result<Value> {
        self.send("POST", path, body).await
    }

    pub async fn patch(&self, path: &str, body: &Value) -> anyhow::Result<Value> {
        self.send("PATCH", path, body).await
    }

    async fn send(&self, method: &str, path: &str, body: &Value) -> anyhow::Result<Value> {
        let (_, answer) = call(&self.app, method, path, ("cookie", &self.cookie), body).await?;
        Ok(answer)
    }

    pub async fn link_till(&self, branch: &str, name: &str) -> anyhow::Result<Till> {
        let path = format!("/branches/{branch}/devices");
        let answer = self.post(&path, &json!({ "name": name })).await?;
        Ok(Till {
            app: self.app.clone(),
            token: format!("Bearer {}", text(&answer, "/token")?),
            after: 0,
            mark: Value::Null,
        })
    }
}

pub struct Till {
    app: Router,
    token: String,
    after: i64,
    mark: Value,
}

impl Till {
    /// Sends events in their order. One that is not taken is a mistake in the demo.
    pub async fn sync(&mut self, events: &[ShopEvent]) -> anyhow::Result<()> {
        for part in events.chunks(MOST_EVENTS) {
            let answer = self.exchange(part).await?;
            if answer["accepted"].as_array().map(Vec::len) != Some(part.len()) {
                bail!("not taken: {} {}", answer["rejected"], answer["retry"]);
            }
        }
        // What came back last says that nothing waits here any more.
        self.exchange(&[]).await?;
        Ok(())
    }

    async fn exchange(&mut self, events: &[ShopEvent]) -> anyhow::Result<Value> {
        let body = json!({
            "events": events, "after": self.after, "afterMark": self.mark, "pending": 0,
            "version": env!("CARGO_PKG_VERSION"),
        });
        let (_, answer) = call(&self.app, "POST", "/sync", ("authorization", &self.token), &body).await?;
        if let Some(last) = answer["events"].as_array().and_then(|all| all.last()) {
            self.after = last["seq"].as_i64().context("no seq")?;
            self.mark = last["mark"].clone();
        }
        Ok(answer)
    }
}

/// The text at this place of an answer.
pub fn text<'a>(answer: &'a Value, place: &str) -> anyhow::Result<&'a str> {
    let found = answer.pointer(place).and_then(Value::as_str);
    found.with_context(|| format!("the answer has no {place}"))
}

async fn call(
    app: &Router,
    method: &str,
    path: &str,
    credential: (&str, &str),
    body: &Value,
) -> anyhow::Result<(HeaderMap, Value)> {
    let request = Request::builder()
        .method(method)
        .uri(format!("/api/v1{path}"))
        .header("x-mahalli", "1")
        .header(credential.0, credential.1)
        .header(header::CONTENT_TYPE, "application/json")
        .extension(ConnectInfo(SocketAddr::from(([127, 0, 0, 1], 0))))
        .body(Body::from(body.to_string()))?;
    let (parts, body) = app.clone().oneshot(request).await?.into_parts();
    let bytes = to_bytes(body, usize::MAX).await?;
    let answer: Value = serde_json::from_slice(&bytes).unwrap_or_default();
    if !parts.status.is_success() {
        bail!("{path} answered {}: {}", parts.status, answer["error"]["message"]);
    }
    Ok((parts.headers, answer))
}
