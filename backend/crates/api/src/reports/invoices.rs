use axum::Json;
use axum::extract::State;
use mahalli_domain::event::Pay;
use mahalli_store::reports::{self, Place};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::{Asked, Person};
use crate::auth::SignedIn;
use crate::branches::millis;
use crate::error::{ApiError, Result};
use crate::extract::Params;
use crate::input;
use crate::page::{self, Page};
use crate::state::AppState;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Invoice {
    sale_id: String,
    no: i64,
    at: i64,
    branch: Branch,
    by: Person,
    pay: Pay,
    customer: Option<String>,
    total: i64,
    discount: i64,
    rate: i64,
    refunded: bool,
}

#[derive(Serialize)]
struct Branch {
    id: Uuid,
    name: String,
}

impl From<reports::Invoice> for Invoice {
    fn from(x: reports::Invoice) -> Self {
        Self {
            sale_id: x.sale_id,
            no: x.no,
            at: millis(x.at),
            branch: Branch {
                id: x.branch.id,
                name: x.branch.name,
            },
            by: x.by.into(),
            pay: x.pay,
            customer: x.customer,
            total: x.total,
            discount: x.discount,
            rate: x.rate,
            refunded: x.refunded,
        }
    }
}

#[derive(Deserialize)]
pub struct Paging {
    cursor: Option<String>,
    limit: Option<i64>,
}

pub async fn get(
    State(app): State<AppState>,
    who: SignedIn,
    Params(asked): Params<Asked>,
    Params(paging): Params<Paging>,
) -> Result<Json<Page<Invoice>>> {
    let size = page::size(paging.limit)?;
    let after = paging.cursor.as_deref().map(read_place).transpose()?;
    let days = asked.days(&app, &who.actor).await?;
    let rows = reports::invoices(&app.db, &who.actor, asked.branch, days, after, size + 1).await?;
    let cursor = |x: &reports::Invoice| write_place(x.place());
    Ok(Json(Page::new(rows, size, cursor, Invoice::from)))
}

fn write_place(place: Place) -> String {
    format!("{}.{}.{}", millis(place.at), place.branch_id, place.seq)
}

fn read_place(cursor: &str) -> Result<Place> {
    const WRONG: ApiError = ApiError::BadRequest("هالصفحة مش موجودة، ارجع لأول اللايحة");
    let mut parts = cursor.splitn(3, '.');
    let mut part = || parts.next().ok_or(WRONG);
    let at = part()?.parse().map_err(|_| WRONG)?;
    Ok(Place {
        at: input::moment(at)?,
        branch_id: part()?.parse().map_err(|_| WRONG)?,
        seq: part()?.parse().map_err(|_| WRONG)?,
    })
}
