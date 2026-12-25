use mahalli_domain::event::Pay;
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

use super::{BranchName, Days, Person, ids, reached};
use crate::{Actor, Result};

#[derive(Debug)]
pub struct Invoice {
    seq: i64,
    pub branch: BranchName,
    pub sale_id: String,
    pub no: i64,
    pub at: OffsetDateTime,
    /// `at` in the branch's time: `2026-01-31 14:05`.
    pub local_time: String,
    pub by: Person,
    pub pay: Pay,
    /// The customer's name.
    pub customer: Option<String>,
    pub total: i64,
    /// Percent.
    pub discount: i64,
    pub rate: i64,
    pub refunded: bool,
}

/// Where an invoice is in the list: the next page goes on after it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Place {
    pub at: OffsetDateTime,
    pub branch_id: Uuid,
    pub seq: i64,
}

impl Invoice {
    #[must_use]
    pub const fn place(&self) -> Place {
        Place {
            at: self.at,
            branch_id: self.branch.id,
            seq: self.seq,
        }
    }
}

#[derive(sqlx::FromRow)]
struct Row {
    seq: i64,
    branch_id: Uuid,
    branch_name: String,
    sale_id: String,
    no: i64,
    at: OffsetDateTime,
    local_time: String,
    by_user: Uuid,
    by_name: Option<String>,
    #[sqlx(try_from = "String")]
    pay: Pay,
    customer: Option<String>,
    total: i64,
    discount: i64,
    rate: i64,
    refunded: bool,
}

/// Up to `limit` invoices after a place in the list, the newest first, refunded ones too. It starts at the place in
/// each branch, by the index, so a late page costs what the first one does.
pub async fn invoices(
    db: &PgPool,
    actor: &Actor,
    branch: Option<Uuid>,
    days: Days,
    after: Option<Place>,
    limit: i64,
) -> Result<Vec<Invoice>> {
    let mut conn = db.acquire().await?;
    let branches = reached(&mut conn, actor, branch).await?;
    let rows: Vec<Row> = sqlx::query_as(
        "select s.seq, b.id as branch_id, b.name as branch_name, s.sale_id, s.no, s.at,
           to_char(s.at at time zone b.timezone, 'YYYY-MM-DD HH24:MI') as local_time, s.by_user, u.name as by_name,
           s.pay, c.name as customer, s.total, s.discount, s.rate, s.refunded
         from branches b
           cross join lateral (
             select * from sales
             where branch_id = b.id and day >= $2
               and day <= least($3, ($4::timestamptz at time zone b.timezone)::date)
               and ($4 is null or (at, branch_id, seq) < ($4, $5, $6))
             order by day desc, at desc, seq desc limit $7
           ) s
           left join users u on u.id = s.by_user and u.account_id = b.account_id
           left join customers c on c.branch_id = b.id and c.id = s.customer_id
         where b.id = any($1)
         order by s.at desc, b.id desc, s.seq desc limit $7",
    )
    .bind(ids(&branches))
    .bind(days.from)
    .bind(days.to)
    .bind(after.map(|x| x.at))
    .bind(after.map(|x| x.branch_id))
    .bind(after.map(|x| x.seq))
    .bind(limit)
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(Row::into_invoice).collect())
}

impl Row {
    fn into_invoice(self) -> Invoice {
        Invoice {
            seq: self.seq,
            branch: BranchName {
                id: self.branch_id,
                name: self.branch_name,
            },
            sale_id: self.sale_id,
            no: self.no,
            at: self.at,
            local_time: self.local_time,
            by: Person {
                id: self.by_user,
                name: self.by_name,
            },
            pay: self.pay,
            customer: self.customer,
            total: self.total,
            discount: self.discount,
            rate: self.rate,
            refunded: self.refunded,
        }
    }
}
