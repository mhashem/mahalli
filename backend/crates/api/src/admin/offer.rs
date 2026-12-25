//! The launch offer: how many accounts get what discount, for how long.
use axum::Json;
use axum::extract::State;
use mahalli_store::payments::{self, OfferChange};
use serde::{Deserialize, Serialize};

use crate::auth::Platform;
use crate::error::Result;
use crate::extract::Input;
use crate::input;
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default()
        .get("/admin/offer", Auth::Admin, one)
        .patch("/admin/offer", Auth::Admin, update)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Offer {
    used: i32,
    limit: i32,
    discount_pct: i32,
    months: i32,
}

impl From<payments::Offer> for Offer {
    fn from(o: payments::Offer) -> Self {
        Self {
            used: o.taken,
            limit: o.places,
            discount_pct: o.discount_pct,
            months: o.months,
        }
    }
}

async fn one(State(app): State<AppState>, _: Platform) -> Result<Json<Offer>> {
    Ok(Json(payments::offer(&app.db).await?.into()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Update {
    limit: Option<i32>,
    discount_pct: Option<i32>,
    months: Option<i32>,
}

async fn update(
    State(app): State<AppState>,
    who: Platform,
    Input(body): Input<Update>,
) -> Result<Json<Offer>> {
    let change = OfferChange {
        places: body.limit.map(input::places).transpose()?,
        discount_pct: body.discount_pct.map(input::percent).transpose()?,
        months: body.months.map(input::months).transpose()?,
    };
    let offer = payments::change_offer(&app.db, &who.admin, &change).await?;
    Ok(Json(offer.into()))
}
