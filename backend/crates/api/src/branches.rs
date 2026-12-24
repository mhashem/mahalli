use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use mahalli_store::branches::{self, Change, NewBranch, Opening};
use serde::{Deserialize, Serialize};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::auth::{Owner, SignedIn};
use crate::error::Result;
use crate::extract::{Id, Input};
use crate::input;
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default()
        .get("/branches", Auth::User, list)
        .post("/branches", Auth::User, create)
        .patch("/branches/{id}", Auth::User, update)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Branch {
    id: Uuid,
    name: String,
    area: String,
    active: bool,
    timezone: String,
    devices: i64,
    last_seen_at: Option<i64>,
}

impl From<branches::Branch> for Branch {
    fn from(b: branches::Branch) -> Self {
        Self {
            id: b.id,
            name: b.name,
            area: b.area,
            active: b.active,
            timezone: b.timezone,
            devices: b.devices,
            last_seen_at: b.last_seen_at.map(millis),
        }
    }
}

/// What opens a branch, at sign-up and later.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BranchInput {
    name: String,
    area: String,
    rate: i64,
    open_u: i64,
    open_l: i64,
}

impl BranchInput {
    pub fn checked(&self) -> Result<NewBranch> {
        Ok(NewBranch {
            name: input::name(&self.name)?,
            area: input::text(&self.area)?,
            opening: Opening {
                rate: input::rate(self.rate)?,
                open_u: input::drawer_cents(self.open_u)?,
                open_l: input::drawer_lira(self.open_l)?,
            },
        })
    }
}

async fn list(State(app): State<AppState>, who: SignedIn) -> Result<Json<Vec<Branch>>> {
    let branches = branches::list(&app.db, &who.actor).await?;
    Ok(Json(branches.into_iter().map(Branch::from).collect()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Create {
    #[serde(flatten)]
    branch: BranchInput,
    copy_items_from: Option<Uuid>,
}

async fn create(
    State(app): State<AppState>,
    Owner(actor): Owner,
    Input(body): Input<Create>,
) -> Result<(StatusCode, Json<Branch>)> {
    let new = body.branch.checked()?;
    let branch = branches::create(&app.db, &actor, &new, body.copy_items_from, app.clock.now()).await?;
    Ok((StatusCode::CREATED, Json(branch.into())))
}

#[derive(Deserialize)]
struct Update {
    name: Option<String>,
    area: Option<String>,
    active: Option<bool>,
}

async fn update(
    State(app): State<AppState>,
    Owner(actor): Owner,
    Id(id): Id,
    Input(body): Input<Update>,
) -> Result<Json<Branch>> {
    let change = Change {
        name: body.name.as_deref().map(input::name).transpose()?,
        area: body.area.as_deref().map(input::text).transpose()?,
        active: body.active,
    };
    Ok(Json(branches::update(&app.db, &actor, id, &change).await?.into()))
}

/// Unix milliseconds, the way the API writes every time.
pub fn millis(time: OffsetDateTime) -> i64 {
    time.unix_timestamp() * 1000 + i64::from(time.millisecond())
}
