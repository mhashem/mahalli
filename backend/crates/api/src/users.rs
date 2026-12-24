use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use mahalli_domain::permissions::Role;
use mahalli_store::users::{self, Change, NewUser, Pin};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::auth::Owner;
use crate::error::{ApiError, Result};
use crate::extract::{Id, Input};
use crate::router::{Auth, Routes};
use crate::state::AppState;
use crate::{input, secrets};

pub fn routes() -> Routes {
    Routes::default()
        .get("/users", Auth::User, list)
        .post("/users", Auth::User, create)
        .patch("/users/{id}", Auth::User, update)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct User {
    id: Uuid,
    name: String,
    role: Role,
    #[serde(skip_serializing_if = "Option::is_none")]
    phone: Option<String>,
    active: bool,
    branch_ids: Vec<Uuid>,
    has_pin: bool,
}

impl From<users::User> for User {
    fn from(u: users::User) -> Self {
        Self {
            id: u.id,
            name: u.name,
            role: u.role,
            phone: u.phone,
            active: u.active,
            branch_ids: u.branch_ids,
            has_pin: u.has_pin,
        }
    }
}

async fn list(State(app): State<AppState>, Owner(actor): Owner) -> Result<Json<Vec<User>>> {
    let users = users::list(&app.db, &actor).await?;
    Ok(Json(users.into_iter().map(User::from).collect()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Create {
    name: String,
    role: Role,
    phone: Option<String>,
    password: Option<String>,
    pin: Option<String>,
    branch_ids: Vec<Uuid>,
}

async fn create(
    State(app): State<AppState>,
    Owner(actor): Owner,
    Input(body): Input<Create>,
) -> Result<(StatusCode, Json<User>)> {
    let new = NewUser {
        name: input::name(&body.name)?,
        role: body.role,
        phone: phone(body.phone)?,
        password_hash: password(body.password).await?,
        pin: pin(body.pin).await?,
        branch_ids: body.branch_ids,
    };
    let user = users::create(&app.db, &actor, &new).await?;
    Ok((StatusCode::CREATED, Json(user.into())))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Update {
    name: Option<String>,
    role: Option<Role>,
    phone: Option<String>,
    password: Option<String>,
    pin: Option<String>,
    branch_ids: Option<Vec<Uuid>>,
    active: Option<bool>,
}

async fn update(
    State(app): State<AppState>,
    Owner(actor): Owner,
    Id(id): Id,
    Input(body): Input<Update>,
) -> Result<Json<User>> {
    if id == actor.user_id && body.password.is_some() {
        // Otherwise a browser left open would be enough to take the account over.
        return Err(ApiError::BadRequest("غيّر كلمة سرّك من حسابك، بالكلمة الحالية"));
    }
    let change = Change {
        name: body.name.as_deref().map(input::name).transpose()?,
        role: body.role,
        phone: phone(body.phone)?,
        password_hash: password(body.password).await?,
        pin: pin(body.pin).await?,
        branch_ids: body.branch_ids,
        active: body.active,
    };
    Ok(Json(users::update(&app.db, &actor, id, &change).await?.into()))
}

fn phone(typed: Option<String>) -> Result<Option<String>> {
    typed
        .map(|p| Ok(input::phone(&p)?.as_str().to_owned()))
        .transpose()
}

async fn password(typed: Option<String>) -> Result<Option<String>> {
    match typed {
        Some(typed) => Ok(Some(secrets::hash_password(input::new_password(&typed)?).await?)),
        None => Ok(None),
    }
}

async fn pin(typed: Option<String>) -> Result<Option<Pin>> {
    match typed {
        Some(typed) => Ok(Some(secrets::hash_pin(input::pin(&typed)?).await?)),
        None => Ok(None),
    }
}
