//! What one account pays: its plan and discount, and its payments.
use axum::Json;
use axum::extract::State;
use axum::http::StatusCode;
use mahalli_domain::subscription::{self as maths, Status};
use mahalli_store::payments::{self, NewPayment};
use mahalli_store::platform::AccountInfo;
use mahalli_store::subscriptions::{self, Change, Terms};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

use super::accounts::{Detail, detail};
use crate::accounts::Subscription as Standing;
use crate::auth::Platform;
use crate::branches::millis;
use crate::error::Result;
use crate::extract::{Id, Input};
use crate::input;
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default()
        .patch("/admin/accounts/{id}/subscription", Auth::Admin, update)
        .get("/admin/accounts/{id}/payments", Auth::Admin, list)
        .post("/admin/accounts/{id}/payments", Auth::Admin, add)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub(super) struct Subscription {
    #[serde(flatten)]
    standing: Standing,
    plan: Option<PlanName>,
    discount: Option<maths::Discount>,
    monthly_cents: Option<i64>,
}

#[derive(Serialize)]
struct PlanName {
    id: Uuid,
    name: String,
}

impl Subscription {
    pub fn at(info: &AccountInfo, now: i64) -> Self {
        let terms = &info.terms;
        Self {
            standing: Standing::at(terms.subscription, now),
            plan: terms
                .plan_id
                .zip(terms.plan_name.clone())
                .map(|(id, name)| PlanName { id, name }),
            discount: discount(terms),
            monthly_cents: monthly(info, now),
        }
    }

    pub fn status(info: &AccountInfo, now: i64) -> Status {
        Standing::at(info.terms.subscription, now).status
    }
}

/// Cents for a month as things are now. `None` without a plan.
pub(super) fn monthly(info: &AccountInfo, now: i64) -> Option<i64> {
    let terms = &info.terms;
    let plan = maths::Plan {
        base_cents: terms.base_cents?,
        per_branch_cents: terms.per_branch_cents?,
        per_user_cents: terms.per_user_cents?,
    };
    let discount = discount(terms);
    Some(maths::monthly(
        &plan,
        info.branches,
        info.users,
        discount.as_ref(),
        now,
    ))
}

fn discount(terms: &Terms) -> Option<maths::Discount> {
    let (pct, until) = terms.discount_pct.zip(terms.discount_until)?;
    (pct > 0).then(|| maths::Discount {
        pct: pct.into(),
        until: millis(until),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Update {
    plan_id: Option<Uuid>,
    discount_pct: Option<i32>,
    discount_until: Option<i64>,
}

async fn update(
    State(app): State<AppState>,
    who: Platform,
    Id(id): Id,
    Input(body): Input<Update>,
) -> Result<Json<Detail>> {
    let change = Change {
        plan_id: body.plan_id,
        discount_pct: body.discount_pct.map(input::percent).transpose()?,
        discount_until: body.discount_until.map(input::moment).transpose()?,
    };
    subscriptions::update(&app.db, &who.admin, id, &change).await?;
    detail(&app, id).await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Payment {
    id: Uuid,
    amount_cents: i64,
    months: i32,
    note: String,
    at: i64,
    paid_until: i64,
    by: String,
}

impl From<payments::Payment> for Payment {
    fn from(p: payments::Payment) -> Self {
        Self {
            id: p.id,
            amount_cents: p.amount_cents,
            months: p.months,
            note: p.note,
            at: millis(p.at),
            paid_until: millis(p.paid_until),
            by: p.by_name,
        }
    }
}

async fn list(State(app): State<AppState>, _: Platform, Id(id): Id) -> Result<Json<Vec<Payment>>> {
    let payments = payments::list(&app.db, id).await?;
    Ok(Json(payments.into_iter().map(Payment::from).collect()))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Add {
    id: Option<Uuid>,
    amount_cents: i64,
    months: i32,
    note: String,
}

async fn add(
    State(app): State<AppState>,
    who: Platform,
    Id(account): Id,
    Input(body): Input<Add>,
) -> Result<(StatusCode, Json<Detail>)> {
    let new = NewPayment {
        id: body.id.unwrap_or_else(|| Uuid::from_bytes(rand::random())),
        amount_cents: input::price_cents(body.amount_cents)?,
        months: input::months(body.months)?,
        note: input::text(&body.note)?,
    };
    payments::add(&app.db, &who.admin, account, &new, app.clock.now()).await?;
    Ok((StatusCode::CREATED, detail(&app, account).await?))
}
