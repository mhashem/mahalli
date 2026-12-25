use axum::Json;
use axum::extract::State;
use mahalli_domain::event::Pay;
use mahalli_domain::money::Cash;
use mahalli_store::reports::{self, Days};
use serde::Serialize;
use uuid::Uuid;

use super::{Asked, write_day};
use crate::auth::SignedIn;
use crate::error::Result;
use crate::extract::Params;
use crate::state::AppState;

#[derive(Serialize)]
pub struct Summary {
    from: String,
    to: String,
    sales: i64,
    profit: i64,
    spent: i64,
    taken: Cash,
    count: i64,
    average: i64,
    days: Vec<DaySales>,
    hours: Vec<HourSales>,
    pay: Vec<PaySales>,
    users: Vec<UserSales>,
    branches: Vec<BranchSales>,
    top: Vec<Product>,
    others: Others,
}

#[derive(Serialize)]
struct DaySales {
    day: String,
    sales: i64,
}

#[derive(Serialize)]
struct HourSales {
    hour: i16,
    sales: i64,
}

#[derive(Serialize)]
struct PaySales {
    pay: Pay,
    sales: i64,
}

#[derive(Serialize)]
struct UserSales {
    id: Uuid,
    name: Option<String>,
    sales: i64,
}

#[derive(Serialize)]
struct BranchSales {
    id: Uuid,
    name: String,
    sales: i64,
    count: i64,
}

#[derive(Serialize)]
struct Product {
    name: String,
    qty: i64,
    sales: i64,
}

#[derive(Serialize)]
struct Others {
    qty: i64,
    sales: i64,
}

pub async fn get(
    State(app): State<AppState>,
    who: SignedIn,
    Params(asked): Params<Asked>,
) -> Result<Json<Summary>> {
    let days = asked.days(&app, &who.actor).await?;
    let summary = reports::summary(&app.db, &who.actor, asked.branch, days).await?;
    Ok(Json(Summary::new(days, summary)))
}

impl Summary {
    fn new(days: Days, summary: reports::Summary) -> Self {
        Self {
            from: write_day(days.from),
            to: write_day(days.to),
            sales: summary.sales,
            profit: summary.profit,
            spent: summary.spent,
            taken: summary.taken,
            count: summary.count,
            average: summary.average(),
            days: list(summary.days, |(day, sales)| DaySales {
                day: write_day(day),
                sales,
            }),
            hours: list(summary.hours, |(hour, sales)| HourSales { hour, sales }),
            pay: list(summary.pay, |(pay, sales)| PaySales { pay, sales }),
            users: list(summary.users, |(person, sales)| UserSales {
                id: person.id,
                name: person.name,
                sales,
            }),
            branches: list(summary.branches, |b| BranchSales {
                id: b.id,
                name: b.name,
                sales: b.sales,
                count: b.count,
            }),
            top: list(summary.top, |x| Product {
                name: x.name,
                qty: x.qty,
                sales: x.sales,
            }),
            others: Others {
                qty: summary.others.qty,
                sales: summary.others.sales,
            },
        }
    }
}

fn list<A, B>(rows: Vec<A>, to_answer: impl Fn(A) -> B) -> Vec<B> {
    rows.into_iter().map(to_answer).collect()
}
