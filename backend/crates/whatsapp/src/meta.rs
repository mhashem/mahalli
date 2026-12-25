//! Sending through Meta's Cloud API. The shapes are from memory of its documentation: see docs/whatsapp.md.
use std::time::Duration;

use async_trait::async_trait;
use mahalli_domain::phone::Phone;
use reqwest::header::RETRY_AFTER;
use reqwest::{Client, Response, StatusCode};
use serde_json::{Value, json};

use crate::{Message, Messenger, SendError, http};

/// Codes of Meta that pass by themselves though the status is 400: too many calls or messages, or out of order.
const PASSING: [i64; 8] = [1, 2, 4, 80_007, 130_429, 131_000, 131_016, 131_056];

pub struct MetaSettings {
    /// `https://graph.facebook.com`
    pub url: String,
    /// `v24.0`
    pub version: String,
    /// Meta calls it the phone number id. It is an id and no phone.
    pub sender_id: String,
    pub token: String,
    /// The approved template of the daily summary, and the language it was approved in.
    pub template: String,
    pub language: String,
    pub timeout: Duration,
}

pub struct MetaMessenger {
    http: Client,
    settings: MetaSettings,
}

impl MetaMessenger {
    pub fn new(settings: MetaSettings) -> reqwest::Result<Self> {
        Ok(Self {
            http: http::client(settings.timeout)?,
            settings,
        })
    }

    fn body(&self, to: &Phone, message: &Message) -> Value {
        let mut body = match message {
            Message::Text { body } => {
                json!({ "type": "text", "text": { "preview_url": false, "body": body } })
            }
            Message::Summary { params } => json!({ "type": "template", "template": self.template(params) }),
        };
        body["messaging_product"] = json!("whatsapp");
        body["recipient_type"] = json!("individual");
        body["to"] = json!(to.as_str().trim_start_matches('+'));
        body
    }

    fn template(&self, params: &[String]) -> Value {
        let params: Vec<Value> = params
            .iter()
            .map(|text| json!({ "type": "text", "text": text }))
            .collect();
        json!({
            "name": self.settings.template,
            "language": { "code": self.settings.language },
            "components": [{ "type": "body", "parameters": params }],
        })
    }
}

#[async_trait]
impl Messenger for MetaMessenger {
    async fn send(&self, to: &Phone, message: &Message) -> Result<(), SendError> {
        let MetaSettings {
            url,
            version,
            sender_id,
            token,
            ..
        } = &self.settings;
        let sent = self
            .http
            .post(format!("{url}/{version}/{sender_id}/messages"))
            .bearer_auth(token)
            .json(&self.body(to, message))
            .send()
            .await;
        match sent {
            Ok(answer) if answer.status().is_success() => Ok(()),
            Ok(answer) => Err(refusal(answer).await),
            Err(error) => Err(unanswered(error)),
        }
    }
}

/// Without a connection it did not get there. After that nobody can say.
fn unanswered(error: reqwest::Error) -> SendError {
    let never_left = error.is_connect() || error.is_builder();
    let why = error.without_url().to_string();
    if never_left {
        SendError::NotNow { why, wait: None }
    } else {
        SendError::Unclear { why }
    }
}

/// Only the status and the code are told on: Meta's words can hold the phone.
async fn refusal(answer: Response) -> SendError {
    let status = answer.status();
    let seconds = answer
        .headers()
        .get(RETRY_AFTER)
        .and_then(|x| x.to_str().ok()?.parse().ok());
    let body: Value = answer.json().await.unwrap_or_default();
    let code = body["error"]["code"].as_i64();
    let why = format!("status {}, code {}", status.as_u16(), code.unwrap_or_default());
    if passes(status, code) {
        SendError::NotNow {
            why,
            wait: seconds.map(Duration::from_secs),
        }
    } else {
        SendError::Refused { why }
    }
}

/// A wrong or old token is ours to mend, and then the message still goes.
fn passes(status: StatusCode, code: Option<i64>) -> bool {
    status.is_server_error()
        || matches!(
            status,
            StatusCode::TOO_MANY_REQUESTS | StatusCode::REQUEST_TIMEOUT | StatusCode::UNAUTHORIZED
        )
        || code.is_some_and(|code| PASSING.contains(&code))
}
