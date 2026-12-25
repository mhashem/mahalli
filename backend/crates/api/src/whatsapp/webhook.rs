//! Where Meta calls. What is not signed by it is not looked at.
use axum::body::Bytes;
use axum::extract::State;
use axum::extract::rejection::BytesRejection;
use axum::http::{HeaderMap, StatusCode};
use mahalli_store::whatsapp::inbox::{self, Received};
use mahalli_whatsapp::inbound::{self, Inbound};
use mahalli_whatsapp::signature::{is_same, is_signed};
use serde::Deserialize;

use crate::error::{ApiError, Result};
use crate::extract::Params;
use crate::state::AppState;

#[derive(Deserialize)]
pub struct Handshake {
    #[serde(rename = "hub.mode")]
    mode: Option<String>,
    #[serde(rename = "hub.verify_token")]
    token: Option<String>,
    #[serde(rename = "hub.challenge")]
    challenge: Option<String>,
}

/// Meta asks once, when the address is set, whether it is ours.
pub async fn shake_hands(State(app): State<AppState>, Params(asked): Params<Handshake>) -> Result<String> {
    let whatsapp = app.whatsapp.ok_or(ApiError::NotFound)?;
    let is_right = asked.mode.as_deref() == Some("subscribe")
        && is_same(
            &whatsapp.0.keys.verify_token,
            asked.token.as_deref().unwrap_or_default(),
        );
    if is_right {
        Ok(asked.challenge.unwrap_or_default())
    } else {
        Err(ApiError::Forbidden("الكلمة مش متل اللي عنّا"))
    }
}

/// Writes down what came and answers at once. An error makes Meta send it again later.
pub async fn receive(
    State(app): State<AppState>,
    headers: HeaderMap,
    body: std::result::Result<Bytes, BytesRejection>,
) -> Result<StatusCode> {
    let whatsapp = app.whatsapp.ok_or(ApiError::NotFound)?;
    let body = body.map_err(|_| ApiError::TooLarge)?;
    let keys = &whatsapp.0.keys;
    let signature = headers.get("x-hub-signature-256").and_then(|x| x.to_str().ok());
    if !is_signed(&keys.app_secret, &body, signature) {
        return Err(ApiError::Unauthorized("التوقيع غلط"));
    }
    let messages: Vec<Received> = inbound::read(&body, &keys.phone_number_id)
        .into_iter()
        .map(received)
        .collect();
    if !messages.is_empty() {
        inbox::add(&whatsapp.0.db, &messages, whatsapp.0.clock.now()).await?;
    }
    Ok(StatusCode::OK)
}

fn received(message: Inbound) -> Received {
    Received {
        phone: message.phone.as_str().to_owned(),
        id: message.id,
        body: message.text,
    }
}
