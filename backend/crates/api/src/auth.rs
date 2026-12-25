//! Who is calling. A handler that takes one of these cannot run for anyone else.
use axum::extract::{FromRequestParts, Request};
use axum::http::request::Parts;
use axum::http::{HeaderMap, header};
use axum::middleware::Next;
use axum::response::Response;
use mahalli_domain::access::Role;
use mahalli_store::admins::{self, Admin};
use mahalli_store::{Actor, devices, sessions};
use uuid::Uuid;

use crate::error::{ApiError, Result};
use crate::secrets::{TokenHash, hash_token};
use crate::state::AppState;

pub const SESSION_COOKIE: &str = "mahalli_session";
pub const ADMIN_COOKIE: &str = "mahalli_admin";
pub const SESSION_SECONDS: i64 = 30 * 24 * 60 * 60;

/// An owner or manager with a live session.
pub struct SignedIn {
    pub actor: Actor,
    pub session: TokenHash,
}

impl FromRequestParts<AppState> for SignedIn {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &AppState) -> Result<Self> {
        let session = hash_token(cookie(&parts.headers, SESSION_COOKIE).ok_or(ApiError::SIGN_IN)?);
        let actor = sessions::find(&app.db, &session, app.clock.now())
            .await?
            .ok_or(ApiError::SIGN_IN)?;
        Ok(Self { actor, session })
    }
}

/// A signed-in user who owns the account.
pub struct Owner(pub Actor);

impl FromRequestParts<AppState> for Owner {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &AppState) -> Result<Self> {
        let SignedIn { actor, .. } = SignedIn::from_request_parts(parts, app).await?;
        if actor.role == Role::Owner {
            Ok(Self(actor))
        } else {
            Err(ApiError::NOT_YOURS)
        }
    }
}

/// A platform admin with a live session. Sessions of users are in another table and never fit here.
pub struct Platform {
    pub admin: Admin,
    pub session: TokenHash,
}

impl FromRequestParts<AppState> for Platform {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &AppState) -> Result<Self> {
        let session = hash_token(cookie(&parts.headers, ADMIN_COOKIE).ok_or(ApiError::SIGN_IN)?);
        let admin = admins::find_session(&app.db, &session, app.clock.now())
            .await?
            .ok_or(ApiError::SIGN_IN)?;
        Ok(Self { admin, session })
    }
}

/// A till with a token that was not revoked.
#[derive(Debug, Clone, Copy)]
pub struct Device {
    pub device_id: Uuid,
    pub branch_id: Uuid,
}

impl FromRequestParts<AppState> for Device {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, app: &AppState) -> Result<Self> {
        const REFUSED: ApiError = ApiError::Unauthorized("هالجهاز مش مربوط، اربطو من جديد");
        let token = bearer(&parts.headers).ok_or(REFUSED)?;
        let till = devices::find(&app.db, &hash_token(token)).await?.ok_or(REFUSED)?;
        Ok(Self {
            device_id: till.device_id,
            branch_id: till.branch_id,
        })
    }
}

/// Another site can make a browser send our cookie, but not this header.
pub async fn require_our_header(request: Request, next: Next) -> Result<Response> {
    if request.headers().get("x-mahalli").is_some_and(|v| v == "1") {
        Ok(next.run(request).await)
    } else {
        Err(ApiError::Forbidden("افتح محلّي من جديد وجرّب"))
    }
}

/// The `Set-Cookie` value that keeps a token in the browser, out of reach of scripts and other sites.
pub fn set_cookie(name: &str, token: &str, seconds: i64) -> String {
    format!("{name}={token}; Path=/; Max-Age={seconds}; HttpOnly; Secure; SameSite=Strict")
}

fn cookie<'a>(headers: &'a HeaderMap, name: &str) -> Option<&'a str> {
    let all = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok());
    all.flat_map(|v| v.split(';'))
        .find_map(|pair| pair.trim().strip_prefix(name)?.strip_prefix('='))
}

fn bearer(headers: &HeaderMap) -> Option<&str> {
    headers
        .get(header::AUTHORIZATION)?
        .to_str()
        .ok()?
        .strip_prefix("Bearer ")
}
