//! Opening an account, signing in and out, and what a user sees of the account.
use axum::Json;
use axum::extract::State;
use axum::http::{HeaderName, StatusCode, header};
use axum::response::IntoResponse;
use mahalli_domain::access::Role;
use mahalli_domain::subscription::{Status, status};
use mahalli_store::accounts::{self, NewAccount};
use mahalli_store::credentials;
use mahalli_store::subscriptions;
use mahalli_store::{Actor, sessions};
use serde::{Deserialize, Serialize};
use time::Duration;
use uuid::Uuid;

use crate::auth::{SESSION_COOKIE, SESSION_SECONDS, SignedIn, set_cookie};
use crate::branches::{Branch, BranchInput, millis};
use crate::error::{ApiError, Result};
use crate::extract::{ClientAddress, Input};
use crate::login::Door;
use crate::router::{Auth, Routes};
use crate::state::AppState;
use crate::{input, login, secrets};

pub fn routes() -> Routes {
    Routes::default()
        .post("/signup", Auth::Open, sign_up)
        .post("/login", Auth::Open, log_in)
        .post("/logout", Auth::User, log_out)
        .get("/me", Auth::User, me)
        .post("/me/password", Auth::User, change_password)
}

#[derive(Serialize)]
struct Me {
    user: UserInMe,
    account: AccountInMe,
    branches: Vec<Branch>,
    subscription: Subscription,
}

#[derive(Serialize)]
struct UserInMe {
    id: Uuid,
    name: String,
    role: Role,
}

#[derive(Serialize)]
struct AccountInMe {
    id: Uuid,
    name: String,
}

#[derive(Serialize)]
pub struct Subscription {
    pub status: Status,
    until: i64,
}

impl Subscription {
    /// Where it stands at `now` and until when; for a late one, since when.
    pub fn at(terms: subscriptions::Subscription, now: i64) -> Self {
        let trial_ends = millis(terms.trial_ends);
        let paid_until = terms.paid_until.map(millis);
        let status = status(trial_ends, paid_until, now);
        let until = match status {
            Status::Trial => trial_ends,
            Status::Active | Status::Late => paid_until.unwrap_or(trial_ends).max(trial_ends),
        };
        Self { status, until }
    }
}

async fn look_up_me(app: &AppState, actor: &Actor) -> Result<Json<Me>> {
    let profile = accounts::profile(&app.db, actor).await?;
    let branches = mahalli_store::branches::list(&app.db, actor).await?;
    Ok(Json(Me {
        user: UserInMe {
            id: actor.user_id,
            name: profile.user_name,
            role: actor.role,
        },
        account: AccountInMe {
            id: actor.account_id,
            name: profile.account_name,
        },
        branches: branches.into_iter().map(Branch::from).collect(),
        subscription: Subscription::at(profile.subscription, millis(app.clock.now())),
    }))
}

async fn me(State(app): State<AppState>, who: SignedIn) -> Result<Json<Me>> {
    look_up_me(&app, &who.actor).await
}

#[derive(Deserialize)]
struct SignUp {
    account: String,
    name: String,
    phone: String,
    password: String,
    branch: BranchInput,
}

async fn sign_up(
    State(app): State<AppState>,
    address: ClientAddress,
    Input(body): Input<SignUp>,
) -> Result<impl IntoResponse> {
    login::count_sign_up(&app, &address).await?;
    let new = NewAccount {
        account: input::name(&body.account)?,
        name: input::name(&body.name)?,
        phone: input::phone(&body.phone)?.as_str().to_owned(),
        branch: body.branch.checked()?,
        password_hash: secrets::hash_password(input::new_password(&body.password)?).await?,
    };
    let actor = accounts::open(&app.db, &new, app.clock.now()).await?;
    let cookie = start_session(&app, &actor, &new.password_hash).await?;
    Ok((StatusCode::CREATED, [cookie], look_up_me(&app, &actor).await?))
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
    let found = credentials::by_phone(&app.db, phone.as_str()).await?;
    let hash = found.as_ref().map(|c| c.password_hash.clone());
    let right = login::prove(&app, &address, Door::Portal, phone.as_str(), body.password, hash).await?;
    let user = found.filter(|_| right).ok_or(ApiError::WRONG_LOGIN)?;
    if !user.account_active {
        return Err(ApiError::Forbidden("الحساب موقّف، احكينا لنرجّعو"));
    }
    let cookie = start_session(&app, &user.actor, &user.password_hash).await?;
    Ok(([cookie], look_up_me(&app, &user.actor).await?))
}

async fn start_session(app: &AppState, actor: &Actor, checked: &str) -> Result<(HeaderName, String)> {
    let (token, hash) = secrets::new_token();
    let now = app.clock.now();
    sessions::start(
        &app.db,
        &hash,
        actor.user_id,
        checked,
        now,
        now + Duration::seconds(SESSION_SECONDS),
    )
    .await?;
    Ok((
        header::SET_COOKIE,
        set_cookie(SESSION_COOKIE, &token, SESSION_SECONDS),
    ))
}

async fn log_out(State(app): State<AppState>, who: SignedIn) -> Result<impl IntoResponse> {
    sessions::end(&app.db, &who.session).await?;
    Ok((
        StatusCode::NO_CONTENT,
        [(header::SET_COOKIE, set_cookie(SESSION_COOKIE, "", 0))],
    ))
}

#[derive(Deserialize)]
struct NewPassword {
    current: String,
    next: String,
}

async fn change_password(
    State(app): State<AppState>,
    who: SignedIn,
    address: ClientAddress,
    Input(body): Input<NewPassword>,
) -> Result<StatusCode> {
    let next = input::new_password(&body.next)?;
    let own = credentials::of_actor(&app.db, &who.actor).await?;
    let checked = Some(own.password_hash.clone());
    if !login::prove(&app, &address, Door::Portal, &own.phone, body.current, checked).await? {
        return Err(ApiError::Forbidden("كلمة السر الحالية غلط"));
    }
    let hash = secrets::hash_password(next).await?;
    credentials::replace(&app.db, &who.actor, &own.password_hash, &hash, &who.session).await?;
    Ok(StatusCode::NO_CONTENT)
}
