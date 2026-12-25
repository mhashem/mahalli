use axum::Json;
use axum::extract::State;
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use mahalli_store::PgPool;
use mahalli_store::admins::{self, Admin};
use serde::{Deserialize, Serialize};
use time::Duration;
use uuid::Uuid;

use crate::auth::{ADMIN_COOKIE, Platform, SESSION_SECONDS, set_cookie};
use crate::error::{ApiError, Result};
use crate::extract::{ClientAddress, Input};
use crate::login::{self, Door};
use crate::router::{Auth, Routes};
use crate::state::AppState;
use crate::{input, secrets};

pub fn routes() -> Routes {
    Routes::default()
        .post("/admin/login", Auth::Open, log_in)
        .post("/admin/logout", Auth::Admin, log_out)
        .get("/admin/me", Auth::Admin, me)
}

/// Adds a platform admin. There is no route for this: only someone on the server itself can.
pub async fn create_admin(db: &PgPool, name: &str, phone: &str, password: &str) -> Result<()> {
    let name = input::name(name)?;
    let phone = input::phone(phone)?;
    let hash = secrets::hash_password(input::new_password(password)?).await?;
    admins::create(db, &name, phone.as_str(), &hash).await?;
    Ok(())
}

#[derive(Serialize)]
struct Me {
    id: Uuid,
    name: String,
}

impl From<Admin> for Me {
    fn from(admin: Admin) -> Self {
        Self {
            id: admin.id,
            name: admin.name,
        }
    }
}

#[derive(Deserialize)]
struct LogIn {
    phone: String,
    password: String,
}

async fn log_in(
    State(app): State<AppState>,
    address: ClientAddress,
    Input(body): Input<LogIn>,
) -> Result<impl IntoResponse> {
    let phone = input::phone(&body.phone)?;
    let found = admins::by_phone(&app.db, phone.as_str()).await?;
    let hash = found.as_ref().map(|c| c.password_hash.clone());
    let right = login::prove(&app, &address, Door::Admin, phone.as_str(), body.password, hash).await?;
    let known = found.filter(|_| right).ok_or(ApiError::WRONG_LOGIN)?;

    let (token, hash) = secrets::new_token();
    let now = app.clock.now();
    let until = now + Duration::seconds(SESSION_SECONDS);
    admins::start_session(&app.db, &hash, &known, now, until).await?;
    let cookie = set_cookie(ADMIN_COOKIE, &token, SESSION_SECONDS);
    Ok(([(header::SET_COOKIE, cookie)], Json(Me::from(known.admin))))
}

async fn log_out(State(app): State<AppState>, who: Platform) -> Result<impl IntoResponse> {
    admins::end_session(&app.db, &who.session).await?;
    let cookie = set_cookie(ADMIN_COOKIE, "", 0);
    Ok((StatusCode::NO_CONTENT, [(header::SET_COOKIE, cookie)]))
}

async fn me(who: Platform) -> Json<Me> {
    Json(who.admin.into())
}
