use std::collections::HashMap;

use axum::Json;
use axum::extract::State;
use mahalli_domain::phone;
use mahalli_domain::subscription::Status;
use mahalli_store::platform::{self, AccountInfo, Filter, Wanted};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::billing::Subscription;
use crate::auth::Platform;
use crate::branches::millis;
use crate::devices::Device;
use crate::error::Result;
use crate::extract::{Id, Input, Params};
use crate::input;
use crate::page::{self, Page};
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default()
        .get("/admin/accounts", Auth::Admin, list)
        .get("/admin/accounts/{id}", Auth::Admin, one)
        .patch("/admin/accounts/{id}", Auth::Admin, update)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Account {
    id: Uuid,
    name: String,
    phone: Option<String>,
    active: bool,
    branches: i64,
    users: i64,
    last_seen_at: Option<i64>,
    pending: i64,
    attention: Vec<Reason>,
    subscription: Subscription,
}

/// Why an account needs us.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
enum Reason {
    Offline,
    Unsent,
    Late,
}

impl Account {
    fn at(info: AccountInfo, now: i64) -> Self {
        Self {
            attention: reasons(&info, now),
            subscription: Subscription::at(&info, now),
            id: info.id,
            name: info.name,
            phone: info.phone,
            active: info.active,
            branches: info.branches,
            users: info.users,
            last_seen_at: info.last_seen_at.map(millis),
            pending: info.pending,
        }
    }
}

fn reasons(info: &AccountInfo, now: i64) -> Vec<Reason> {
    let late = Subscription::status(info, now) == Status::Late;
    [
        (info.offline, Reason::Offline),
        (info.unsent, Reason::Unsent),
        (late, Reason::Late),
    ]
    .into_iter()
    .filter_map(|(holds, reason)| holds.then_some(reason))
    .collect()
}

pub(super) fn needs_attention(info: &AccountInfo, now: i64) -> bool {
    !reasons(info, now).is_empty()
}

#[derive(Deserialize)]
struct Search {
    q: Option<String>,
    filter: Option<FilterName>,
    cursor: Option<Uuid>,
    limit: Option<i64>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
enum FilterName {
    Attention,
    Trial,
    Late,
}

impl From<FilterName> for Filter {
    fn from(name: FilterName) -> Self {
        match name {
            FilterName::Attention => Self::Attention,
            FilterName::Trial => Self::Trial,
            FilterName::Late => Self::Late,
        }
    }
}

async fn list(
    State(app): State<AppState>,
    _: Platform,
    Params(search): Params<Search>,
) -> Result<Json<Page<Account>>> {
    let size = page::size(search.limit)?;
    let typed = search.q.as_deref().map(input::text).transpose()?;
    let typed = typed.filter(|q| !q.is_empty());
    let wanted = Wanted {
        id: None,
        phone: typed.as_deref().and_then(phone::part),
        name: typed,
        filter: search.filter.map(Filter::from),
        after: search.cursor,
        limit: Some(size + 1),
    };
    let now = app.clock.now();
    let found = platform::list(&app.db, &wanted, now).await?;
    let to_answer = |c| Account::at(c, millis(now));
    Ok(Json(Page::new(found, size, |c| c.id.to_string(), to_answer)))
}

/// Everything about one account that is ours to know.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Detail {
    #[serde(flatten)]
    account: Account,
    branch_list: Vec<Branch>,
}

#[derive(Serialize)]
struct Branch {
    id: Uuid,
    name: String,
    area: String,
    active: bool,
    devices: Vec<Device>,
}

pub(super) async fn detail(app: &AppState, id: Uuid) -> Result<Json<Detail>> {
    let now = app.clock.now();
    let info = platform::find(&app.db, id, now).await?;
    let mut devices: HashMap<Uuid, Vec<Device>> = HashMap::new();
    for (branch, device) in platform::devices(&app.db, id).await? {
        devices.entry(branch).or_default().push(device.into());
    }
    let branches = platform::branches(&app.db, id).await?.into_iter();
    let branch_list = branches.map(|b| Branch {
        devices: devices.remove(&b.id).unwrap_or_default(),
        id: b.id,
        name: b.name,
        area: b.area,
        active: b.active,
    });
    Ok(Json(Detail {
        account: Account::at(info, millis(now)),
        branch_list: branch_list.collect(),
    }))
}

async fn one(State(app): State<AppState>, _: Platform, Id(id): Id) -> Result<Json<Detail>> {
    detail(&app, id).await
}

#[derive(Deserialize)]
struct Update {
    active: bool,
}

async fn update(
    State(app): State<AppState>,
    who: Platform,
    Id(id): Id,
    Input(body): Input<Update>,
) -> Result<Json<Detail>> {
    platform::set_active(&app.db, &who.admin, id, body.active).await?;
    detail(&app, id).await
}
