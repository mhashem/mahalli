//! What owners and managers ask about their shops, from the tables that `read_tables` keeps.
//!
//! Each function takes the [`Actor`] who asks and, if they want only one, a branch: without it, it answers for every
//! branch they reach. Days are those of each branch's own time zone.
mod attention;
mod invoices;
mod summary;

use sqlx::{PgConnection, PgPool, Postgres, Transaction};
use time::{Date, OffsetDateTime};
use uuid::Uuid;

pub use attention::{Alert, Attention, Debt, LowItem, ShortDrawer, SilentTill, attention};
pub use invoices::{Invoice, Place, invoices};
pub use summary::{BranchSales, Others, Product, Summary, summary};

use crate::branches::{self, Branch};
use crate::{Actor, Result};

/// From one day to another, both included.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Days {
    pub from: Date,
    pub to: Date,
}

impl Days {
    pub fn each(self) -> impl Iterator<Item = Date> {
        std::iter::successors(Some(self.from), |day| day.next_day()).take_while(move |day| *day <= self.to)
    }
}

/// Who did something. The account may not know them: see `by` in docs/api.md.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Person {
    pub id: Uuid,
    pub name: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BranchName {
    pub id: Uuid,
    pub name: String,
}

/// The day it is now in the branch, or in the oldest of the branches this user reaches.
pub async fn today(db: &PgPool, actor: &Actor, branch: Option<Uuid>, now: OffsetDateTime) -> Result<Date> {
    let mut conn = db.acquire().await?;
    let reached = reached(&mut conn, actor, branch).await?;
    let zone = reached.first().map_or("Asia/Beirut", |b| b.timezone.as_str());
    let day = sqlx::query_scalar("select ($1::timestamptz at time zone $2)::date")
        .bind(now)
        .bind(zone)
        .fetch_one(&mut *conn)
        .await?;
    Ok(day)
}

/// The branch asked for, if this user may see it, or every branch they reach, oldest first.
async fn reached(conn: &mut PgConnection, actor: &Actor, only: Option<Uuid>) -> Result<Vec<Branch>> {
    if let Some(id) = only {
        branches::check_access(&mut *conn, actor, id).await?;
    }
    branches::select(conn, actor, only).await
}

fn ids(branches: &[Branch]) -> Vec<Uuid> {
    branches.iter().map(|b| b.id).collect()
}

/// Every query in it sees the same moment, so numbers that belong together agree while tills go on selling.
async fn snapshot(db: &PgPool) -> Result<Transaction<'static, Postgres>> {
    Ok(db
        .begin_with("begin isolation level repeatable read read only")
        .await?)
}
