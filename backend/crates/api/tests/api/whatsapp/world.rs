//! A server with WhatsApp on, and people who write to it.
use std::sync::Arc;

use axum::body::Body;
use mahalli_api::{AppState, WhatsApp};
use mahalli_whatsapp::fake::FakeMessenger;
use mahalli_whatsapp::{Assistant, AssistantError, Keys, Message, Messenger};
use ring::hmac;
use serde_json::{Value, json};
use sqlx::PgPool;

use crate::reports::sold;
use crate::support::{Client, Reply, Server};
use crate::till::{Till, event};

pub const OUR_NUMBER: &str = "1000001";
pub const OUR_PHONE: &str = "+9611000000";
const SECRET: &str = "a made up app secret";
pub const VERIFY: &str = "a made up verify token";

pub struct World {
    pub server: Server,
    pub whatsapp: WhatsApp,
    /// What was sent, when the messenger is the fake one.
    pub sent: Arc<FakeMessenger>,
}

impl World {
    pub fn new(db: PgPool) -> Self {
        Self::with_assistant(db, None)
    }

    pub fn with_assistant(db: PgPool, assistant: Option<Arc<dyn Assistant>>) -> Self {
        let sent = Arc::new(FakeMessenger::default());
        let mut world = Self::sending_with(db, sent.clone(), assistant);
        world.sent = sent;
        world
    }

    pub fn sending_with(
        db: PgPool,
        messenger: Arc<dyn Messenger>,
        assistant: Option<Arc<dyn Assistant>>,
    ) -> Self {
        let mut whatsapp = None;
        let server = Server::new(db).with_router(|state| {
            let (db, clock) = (state.db.clone(), state.clock.clone());
            whatsapp = Some(WhatsApp::new(db, clock, keys(), messenger, assistant));
            mahalli_api::app(AppState {
                whatsapp: whatsapp.clone(),
                ..state
            })
        });
        Self {
            server,
            whatsapp: whatsapp.unwrap(),
            sent: Arc::default(),
        }
    }

    /// Meta's call that says someone wrote a text.
    pub async fn receive(&self, id: &str, from: &str, text: &str) {
        let reply = self.call(&written(id, from, text)).await;
        assert_eq!((reply.status, reply.body), (200, Value::Null));
    }

    pub async fn call(&self, body: &str) -> Reply {
        self.call_signed(body, Some(&signature(body))).await
    }

    pub async fn call_signed(&self, body: &str, signature: Option<&str>) -> Reply {
        let mut meta = self.server.guest().without_header("x-mahalli");
        if let Some(signature) = signature {
            meta = meta.with_header("x-hub-signature-256", signature);
        }
        meta.send("POST", "/webhook/whatsapp", Body::from(body.to_owned()))
            .await
    }

    /// One round of every job but the summaries.
    pub async fn work(&self) {
        self.whatsapp.answer_questions().await;
        self.whatsapp.send_messages().await;
    }

    /// Writes to us for the first time, without which nobody gets a summary.
    pub async fn greet(&self, from: &str) {
        self.ask(from, "مرحبا").await;
    }

    /// Asks, and gives back the one text that came.
    pub async fn ask(&self, from: &str, text: &str) -> String {
        let id = uuid::Uuid::new_v4().to_string();
        self.receive(&id, from, text).await;
        self.work().await;
        let sent = self.sent.take();
        assert_eq!(sent.len(), 1, "{sent:?}");
        assert_eq!(sent[0].0.as_str(), format!("+{from}"));
        text_of(&sent[0].1)
    }
}

pub fn text_of(message: &Message) -> String {
    match message {
        Message::Text { body } => body.clone(),
        Message::Summary { .. } => unreachable!("a summary where a text belongs"),
    }
}

fn keys() -> Keys {
    Keys {
        phone_number_id: OUR_NUMBER.into(),
        phone: OUR_PHONE.into(),
        app_secret: SECRET.into(),
        verify_token: VERIFY.into(),
    }
}

/// With another library than the server's, so one mistake cannot hide in both.
pub fn signature(body: &str) -> String {
    let key = hmac::Key::new(hmac::HMAC_SHA256, SECRET.as_bytes());
    format!("sha256={}", hex::encode(hmac::sign(&key, body.as_bytes())))
}

pub fn written(id: &str, from: &str, text: &str) -> String {
    let message = json!({ "from": from, "id": id, "timestamp": "1767254400", "type": "text", "text": { "body": text } });
    json!({
        "object": "whatsapp_business_account",
        "entry": [{ "id": "2000002", "changes": [{ "field": "messages", "value": {
            "messaging_product": "whatsapp",
            "metadata": { "display_phone_number": "9611000000", "phone_number_id": OUR_NUMBER },
            "contacts": [{ "profile": { "name": "سامي" }, "wa_id": from }],
            "messages": [message],
        } }] }],
    })
    .to_string()
}

/// Says the same to everyone, whatever they ask.
pub struct Says(pub Result<&'static str, ()>);

#[async_trait::async_trait]
impl Assistant for Says {
    async fn choose(&self, _: &str) -> Result<String, AssistantError> {
        self.0
            .map(str::to_owned)
            .map_err(|()| AssistantError::Unreachable)
    }
}

/// Sells once for `total` in this branch, and leaves `stock` pieces of an item that should have 5.
pub async fn sell(server: &Server, owner: &Client<'_>, branch: &str, total: i64, stock: i64) {
    let mut till = Till::enrol(server, owner, branch).await;
    let item = json!({ "id": "milk", "name": "حليب", "cat": "food", "price": 100, "cost": 60, "min": 5, "barcode": "" });
    let by = uuid::Uuid::new_v4().to_string();
    let events = [
        sold(server, &by, 1001, "usd", total),
        event(server, json!({ "type": "itemSaved", "item": item })),
        event(
            server,
            json!({ "type": "stockCounted", "itemId": "milk", "qty": stock }),
        ),
    ];
    let answer = till.sync(&events).await;
    assert_eq!(answer["rejected"], json!([]), "{answer}");
}
