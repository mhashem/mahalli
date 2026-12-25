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

#[derive(Serialize, Deserialize)]
pub struct Hour {
    /// `null` is no summary, and must be said.
    #[serde(deserialize_with = "Option::deserialize")]
    hour: Option<i16>,
}

pub async fn get(State(app): State<AppState>, who: SignedIn) -> Result<Json<Hour>> {
    let hour = summaries::hour(&app.db, &who.actor).await?;
    Ok(Json(Hour { hour }))
}

pub async fn set(
    State(app): State<AppState>,
    who: SignedIn,
    Input(chosen): Input<Hour>,
) -> Result<Json<Hour>> {
    if chosen.hour.is_some_and(|hour| !(0..24).contains(&hour)) {
        return Err(ApiError::BadRequest("اختار ساعة من 0 لـ 23"));
    }
    summaries::set_hour(&app.db, &who.actor, chosen.hour).await?;
    Ok(Json(chosen))
}
