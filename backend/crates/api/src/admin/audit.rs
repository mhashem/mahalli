use axum::Json;
use axum::extract::State;
use mahalli_store::audit;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use uuid::Uuid;

use crate::auth::Platform;
use crate::branches::millis;
use crate::error::Result;
use crate::extract::Params;
use crate::page::{self, Page};
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default().get("/admin/audit", Auth::Admin, list)
}

#[derive(Serialize)]
struct Row {
    id: i64,
    at: i64,
    action: String,
    target: Uuid,
    account: Option<Account>,
    by: Option<By>,
    details: Option<Value>,
}

#[derive(Serialize)]
struct Account {
    id: Uuid,
    name: String,
}

#[derive(Serialize)]
struct By {
    name: String,
    /// One of us, or a user of the account.
    admin: bool,
}

impl From<audit::Row> for Row {
    fn from(row: audit::Row) -> Self {
        let admin = row.by_admin;
        let account = row.account_id.zip(row.account_name);
        Self {
            id: row.id,
            at: millis(row.at),
            action: row.action,
            target: row.target,
            account: account.map(|(id, name)| Account { id, name }),
            by: row.by_name.map(|name| By { name, admin }),
            details: row.details,
        }
    }
}

#[derive(Deserialize)]
struct Search {
    account: Option<Uuid>,
    cursor: Option<i64>,
    limit: Option<i64>,
}

async fn list(
    State(app): State<AppState>,
    _: Platform,
    Params(search): Params<Search>,
) -> Result<Json<Page<Row>>> {
    let size = page::size(search.limit)?;
    let rows = audit::list(&app.db, search.account, search.cursor, size + 1).await?;
    Ok(Json(Page::new(rows, size, |r| r.id.to_string(), Row::from)))
}
