use std::collections::HashMap;

use mahalli_domain::event::Pay;
use mahalli_domain::money::{Cash, round_div};
use sqlx::{PgConnection, PgPool};
use time::Date;
use uuid::Uuid;

use super::{Days, Person, ids, reached, snapshot};
use crate::branches::Branch;
use crate::{Actor, Result};

/// How many names of goods a report lists.
const TOP: usize = 10;

/// Sales that count: not refunded and not taken back. `days`, `hours`, `pay`, `users`, `branches`, and `top` with
/// `others`, each add up to `sales`. Money is cents.
#[derive(Debug)]
pub struct Summary {
    pub sales: i64,
    /// Before expenses.
    pub profit: i64,
    pub spent: i64,
    /// Notes that went out of the drawer without being an expense.
    pub taken: Cash,
    pub count: i64,
    /// Every day asked for.
    pub days: Vec<(Date, i64)>,
    /// All 24.
    pub hours: Vec<(i16, i64)>,
    /// All four.
    pub pay: Vec<(Pay, i64)>,
    /// Who sold, most first.
    pub users: Vec<(Person, i64)>,
    /// Every branch asked for, oldest first.
    pub branches: Vec<BranchSales>,
    /// The names that sold the most pieces.
    pub top: Vec<Product>,
    pub others: Others,
}

#[derive(Debug)]
pub struct BranchSales {
    pub id: Uuid,
    pub name: String,
    pub sales: i64,
    pub count: i64,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Product {
    pub name: String,
    pub qty: i64,
    pub sales: i64,
}

/// What is not in `top`, together.
#[derive(Debug, Default)]
pub struct Others {
    pub qty: i64,
    pub sales: i64,
}

impl Summary {
    /// Of a sale, to the nearest cent.
    #[must_use]
    pub const fn average(&self) -> i64 {
        if self.count == 0 {
            0
        } else {
            round_div(self.sales, self.count)
        }
    }
}

pub async fn summary(db: &PgPool, actor: &Actor, branch: Option<Uuid>, days: Days) -> Result<Summary> {
    let mut tx = snapshot(db).await?;
    let branches = reached(&mut tx, actor, branch).await?;
    let ids = ids(&branches);
    let sums = Sums::read(&mut tx, &ids, days).await?;
    let (top, others) = products(&mut tx, &ids, days).await?;
    Ok(Summary {
        sales: sums.all.sales,
        profit: sums.all.sales - sums.all.cost,
        spent: spent(&mut tx, &ids, days).await?,
        taken: taken(&mut tx, &ids, days).await?,
        count: sums.all.count,
        days: days.each().map(|day| (day, sales(&sums.days, &day))).collect(),
        hours: (0..24).map(|hour| (hour, sales(&sums.hours, &hour))).collect(),
        pay: [Pay::Usd, Pay::Lbp, Pay::Card, Pay::Debt]
            .map(|pay| (pay, sales(&sums.pay, pay.as_str())))
            .into(),
        users: people(&mut tx, actor, &sums.users).await?,
        branches: branches.into_iter().map(|b| of_branch(b, &sums)).collect(),
        top,
        others,
    })
}

fn of_branch(branch: Branch, sums: &Sums) -> BranchSales {
    let sum = sums.branches.get(&branch.id).copied().unwrap_or_default();
    BranchSales {
        id: branch.id,
        name: branch.name,
        sales: sum.sales,
        count: sum.count,
    }
}

#[derive(Debug, Clone, Copy, Default)]
struct Sum {
    count: i64,
    sales: i64,
    cost: i64,
}

fn sales<Q: std::hash::Hash + Eq + ?Sized, K: std::hash::Hash + Eq + std::borrow::Borrow<Q>>(
    sums: &HashMap<K, Sum>,
    key: &Q,
) -> i64 {
    sums.get(key).map_or(0, |sum| sum.sales)
}

/// The same sales added up in each way a report shows them.
#[derive(Default)]
struct Sums {
    all: Sum,
    days: HashMap<Date, Sum>,
    hours: HashMap<i16, Sum>,
    pay: HashMap<String, Sum>,
    users: HashMap<Uuid, Sum>,
    branches: HashMap<Uuid, Sum>,
}

/// One sum. The one key that is there says of what; without any it is the sum of all.
#[derive(sqlx::FromRow)]
struct SumRow {
    day: Option<Date>,
    hour: Option<i16>,
    pay: Option<String>,
    by_user: Option<Uuid>,
    branch_id: Option<Uuid>,
    count: i64,
    sales: i64,
    cost: i64,
}

impl Sums {
    /// Costs too large for a `bigint` can only be typed by mistake. They stop at its end, or one till's mistake would
    /// leave the owner without any report of those days.
    async fn read(conn: &mut PgConnection, branches: &[Uuid], days: Days) -> Result<Self> {
        let rows: Vec<SumRow> = sqlx::query_as(
            "select day, hour, pay, by_user, branch_id, coalesce(sum(count), 0)::bigint as count,
               coalesce(sum(sales), 0)::bigint as sales, least(coalesce(sum(cost), 0), 9223372036854775807)::bigint as cost
             from day_sales where branch_id = any($1) and day between $2 and $3
             group by grouping sets ((), (day), (hour), (pay), (by_user), (branch_id))",
        )
        .bind(branches)
        .bind(days.from)
        .bind(days.to)
        .fetch_all(conn)
        .await?;
        let mut sums = Self::default();
        rows.into_iter().for_each(|row| sums.put(row));
        Ok(sums)
    }

    fn put(&mut self, row: SumRow) {
        let sum = Sum {
            count: row.count,
            sales: row.sales,
            cost: row.cost,
        };
        if let Some(day) = row.day {
            self.days.insert(day, sum);
        } else if let Some(hour) = row.hour {
            self.hours.insert(hour, sum);
        } else if let Some(pay) = row.pay {
            self.pay.insert(pay, sum);
        } else if let Some(user) = row.by_user {
            self.users.insert(user, sum);
        } else if let Some(branch) = row.branch_id {
            self.branches.insert(branch, sum);
        } else {
            self.all = sum;
        }
    }
}

async fn spent(conn: &mut PgConnection, branches: &[Uuid], days: Days) -> Result<i64> {
    let spent = sqlx::query_scalar(
        "select coalesce(sum(amount), 0)::bigint from expenses
         where branch_id = any($1) and day between $2 and $3",
    )
    .bind(branches)
    .bind(days.from)
    .bind(days.to)
    .fetch_one(conn)
    .await?;
    Ok(spent)
}

async fn taken(conn: &mut PgConnection, branches: &[Uuid], days: Days) -> Result<Cash> {
    let (u, l) = sqlx::query_as(
        "select coalesce(sum(u), 0)::bigint, coalesce(sum(l), 0)::bigint from cash_taken
         where branch_id = any($1) and day between $2 and $3",
    )
    .bind(branches)
    .bind(days.from)
    .bind(days.to)
    .fetch_one(conn)
    .await?;
    Ok(Cash { u, l })
}

/// By name, as the till does it: a branch may have its own id for the same thing.
async fn products(conn: &mut PgConnection, branches: &[Uuid], days: Days) -> Result<(Vec<Product>, Others)> {
    let rows: Vec<(i64, Option<String>, i64, i64)> = sqlx::query_as(
        "with goods as (
           select name, sum(qty) as qty, sum(sales) as sales,
             row_number() over (order by sum(qty) desc, sum(sales) desc, name collate \"C\") as place
           from day_items where branch_id = any($1) and day between $2 and $3
           group by name
         )
         select least(place, $4 + 1) as place, case when min(place) <= $4 then min(name) end as name,
           sum(qty)::bigint, sum(sales)::bigint
         from goods group by least(place, $4 + 1) order by 1",
    )
    .bind(branches)
    .bind(days.from)
    .bind(days.to)
    .bind(i64::try_from(TOP).unwrap_or(i64::MAX - 1))
    .fetch_all(conn)
    .await?;
    let mut top = Vec::with_capacity(TOP);
    let mut others = Others::default();
    for (_, name, qty, sales) in rows {
        match name {
            Some(name) => top.push(Product { name, qty, sales }),
            None => others = Others { qty, sales },
        }
    }
    Ok((top, others))
}

/// The sums of people with their names, as far as the account knows them.
async fn people(
    conn: &mut PgConnection,
    actor: &Actor,
    sums: &HashMap<Uuid, Sum>,
) -> Result<Vec<(Person, i64)>> {
    let ids: Vec<Uuid> = sums.keys().copied().collect();
    let names: Vec<(Uuid, String)> =
        sqlx::query_as("select id, name from users where account_id = $1 and id = any($2)")
            .bind(actor.account_id)
            .bind(ids)
            .fetch_all(conn)
            .await?;
    let mut names: HashMap<Uuid, String> = names.into_iter().collect();
    let mut people: Vec<(Person, i64)> = sums
        .iter()
        .map(|(id, sum)| {
            let name = names.remove(id);
            (Person { id: *id, name }, sum.sales)
        })
        .collect();
    people.sort_by_key(|(person, sales)| (-sales, person.id));
    Ok(people)
}
