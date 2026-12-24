use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use mahalli_store::devices;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::SignedIn;
use crate::branches::millis;
use crate::error::Result;
use crate::extract::{Id, Input};
use crate::router::{Auth, Routes};
use crate::state::AppState;
use crate::{input, secrets};

pub fn routes() -> Routes {
    Routes::default()
        .get("/branches/{id}/devices", Auth::User, list)
        .post("/branches/{id}/devices", Auth::User, enrol)
        .delete("/devices/{id}", Auth::User, revoke)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Device {
    id: Uuid,
    name: String,
    number: i32,
    last_seen_at: Option<i64>,
    pending: i32,
    version: Option<String>,
    revoked: bool,
}

impl From<devices::Device> for Device {
    fn from(d: devices::Device) -> Self {
        Self {
            id: d.id,
            name: d.name,
            number: d.number,
            last_seen_at: d.last_seen_at.map(millis),
            pending: d.pending,
            version: d.version,
            revoked: d.revoked,
        }
    }
}

async fn list(State(app): State<AppState>, who: SignedIn, Id(branch): Id) -> Result<Json<Vec<Device>>> {
    let devices = devices::list(&app.db, &who.actor, branch).await?;
    Ok(Json(devices.into_iter().map(Device::from).collect()))
}

#[derive(Deserialize)]
struct Enrol {
    name: String,
}

#[derive(Serialize)]
struct Enrolled {
    device: Device,
    token: String,
}

async fn enrol(
    State(app): State<AppState>,
    who: SignedIn,
    Id(branch): Id,
    Input(body): Input<Enrol>,
) -> Result<(StatusCode, Json<Enrolled>)> {
    let name = input::name(&body.name)?;
    let (token, hash) = secrets::new_token();
    let device = devices::enrol(&app.db, &who.actor, branch, &name, &hash).await?;
    Ok((
        StatusCode::CREATED,
        Json(Enrolled {
            device: device.into(),
            token,
        }),
    ))
}

async fn revoke(State(app): State<AppState>, who: SignedIn, Id(device): Id) -> Result<StatusCode> {
    devices::revoke(&app.db, &who.actor, device).await?;
    Ok(StatusCode::NO_CONTENT)
}
