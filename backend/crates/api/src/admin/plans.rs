use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use mahalli_domain::subscription::Plan as Prices;
use mahalli_store::plans::{self, Change, NewPlan};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::Platform;
use crate::error::Result;
use crate::extract::{Id, Input};
use crate::input;
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default()
        .get("/admin/plans", Auth::Admin, list)
        .post("/admin/plans", Auth::Admin, create)
        .patch("/admin/plans/{id}", Auth::Admin, update)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Plan {
    id: Uuid,
    name: String,
    base_cents: i64,
    per_branch_cents: i64,
    per_user_cents: i64,
    active: bool,
}

impl From<plans::Plan> for Plan {
    fn from(p: plans::Plan) -> Self {
        Self {
            id: p.id,
            name: p.name,
            base_cents: p.base_cents,
            per_branch_cents: p.per_branch_cents,
            per_user_cents: p.per_user_cents,
            active: p.active,
        }
    }
}

async fn list(State(app): State<AppState>, _: Platform) -> Result<Json<Vec<Plan>>> {
    let plans = plans::list(&app.db).await?;
    Ok(Json(plans.into_iter().map(Plan::from).collect()))
}

#[derive(Deserialize)]
struct Create {
    name: String,
    #[serde(flatten)]
    prices: Prices,
}

async fn create(
    State(app): State<AppState>,
    who: Platform,
    Input(body): Input<Create>,
) -> Result<(StatusCode, Json<Plan>)> {
    let new = NewPlan {
        name: input::name(&body.name)?,
        prices: Prices {
            base_cents: input::price_cents(body.prices.base_cents)?,
            per_branch_cents: input::price_cents(body.prices.per_branch_cents)?,
            per_user_cents: input::price_cents(body.prices.per_user_cents)?,
        },
    };
    let plan = plans::create(&app.db, &who.admin, &new).await?;
    Ok((StatusCode::CREATED, Json(plan.into())))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Update {
    name: Option<String>,
    base_cents: Option<i64>,
    per_branch_cents: Option<i64>,
    per_user_cents: Option<i64>,
    active: Option<bool>,
}

async fn update(
    State(app): State<AppState>,
    who: Platform,
    Id(id): Id,
    Input(body): Input<Update>,
) -> Result<Json<Plan>> {
    let change = Change {
        name: body.name.as_deref().map(input::name).transpose()?,
        base_cents: body.base_cents.map(input::price_cents).transpose()?,
        per_branch_cents: body.per_branch_cents.map(input::price_cents).transpose()?,
        per_user_cents: body.per_user_cents.map(input::price_cents).transpose()?,
        active: body.active,
    };
    Ok(Json(
        plans::update(&app.db, &who.admin, id, &change).await?.into(),
    ))
}
