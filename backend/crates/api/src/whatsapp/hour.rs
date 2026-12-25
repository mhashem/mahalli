//! At which hour of their day someone gets the daily summary. Nobody gets it before they chose one, because Meta wants
//! people to have asked for what is sent to them.
use axum::Json;
use axum::extract::State;
use mahalli_store::whatsapp::summaries;
use serde::{Deserialize, Serialize};

use crate::auth::SignedIn;
use crate::error::{ApiError, Result};
use crate::extract::Input;
use crate::state::AppState;

#[derive(Deserialize)]
pub struct Hour {
    /// `null` is no summary, and must be said.
    #[serde(deserialize_with = "Option::deserialize")]
    hour: Option<i16>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Choice {
    hour: Option<i16>,
    /// Nothing comes until they write to our number from their phone.
    waiting_for_message: bool,
    our_phone: String,
}

pub async fn get(State(app): State<AppState>, who: SignedIn) -> Result<Json<Choice>> {
    let whatsapp = app.whatsapp.ok_or(ApiError::NotFound)?;
    let summaries::Choice { hour, wrote } = summaries::choice(&app.db, &who.actor).await?;
    Ok(Json(Choice {
        hour,
        waiting_for_message: hour.is_some() && !wrote,
        our_phone: whatsapp.0.keys.phone.clone(),
    }))
}

pub async fn set(
    State(app): State<AppState>,
    who: SignedIn,
    Input(chosen): Input<Hour>,
) -> Result<Json<Choice>> {
    if app.whatsapp.is_none() {
        return Err(ApiError::NotFound);
    }
    if chosen.hour.is_some_and(|hour| !(0..24).contains(&hour)) {
        return Err(ApiError::BadRequest("اختار ساعة من 0 لـ 23"));
    }
    summaries::set_hour(&app.db, &who.actor, chosen.hour).await?;
    get(State(app), who).await
}
