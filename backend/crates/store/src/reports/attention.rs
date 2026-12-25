use sqlx::postgres::{PgArguments, PgRow};
use sqlx::query::QueryAs;
use sqlx::{FromRow, PgConnection, PgPool, Postgres};
use time::{Duration, OffsetDateTime};
use uuid::Uuid;

use super::{BranchName, Person, ids, reached, snapshot};
use crate::{Actor, Result};

/// The most of one kind that are named.
const NAMED: i64 = 100;
const UNSEEN: Duration = Duration::hours(24);
const RECENT: Duration = Duration::days(7);
const UNPAID: Duration = Duration::days(21);

/// What needs a look now. docs/api.md says when each kind does.
#[derive(Debug)]
pub struct Attention {
    pub offline: Alert<SilentTill>,
    pub short_drawer: Alert<ShortDrawer>,
    pub low_stock: Alert<LowItem>,
    pub debt: Alert<Debt>,
}

/// All of a kind are counted, and the most urgent are named, those first.
#[derive(Debug)]
pub struct Alert<T> {
    pub count: i64,
    pub named: Vec<(BranchName, T)>,
}

#[derive(Debug, sqlx::FromRow)]
pub struct SilentTill {
    pub id: Uuid,
    pub name: String,
    /// `None`: never.
    pub last_seen_at: Option<OffsetDateTime>,
    pub pending: i32,
}

/// Counted less expected, in cents and in lira.
#[derive(Debug)]
pub struct ShortDrawer {
    pub at: OffsetDateTime,
    pub by: Person,
    pub diff_u: i64,
    pub diff_l: i64,
}

#[derive(Debug, sqlx::FromRow)]
pub struct LowItem {
    pub id: String,
    pub name: String,
    pub stock: i64,
    pub min: i64,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Debt {
    pub id: String,
    pub name: String,
    pub balance: i64,
    /// The branch's own, now.
    pub rate: i64,
    pub since: OffsetDateTime,
}

/// For every branch this user reaches that is on.
pub async fn attention(db: &PgPool, actor: &Actor, now: OffsetDateTime) -> Result<Attention> {
    let mut tx = snapshot(db).await?;
    let mut branches = reached(&mut tx, actor, None).await?;
    branches.retain(|b| b.active);
    let ids = ids(&branches);
    Ok(Attention {
        offline: offline(&mut tx, &ids, now - UNSEEN).await?,
        short_drawer: short_drawers(&mut tx, &ids, now - RECENT).await?,
        low_stock: low_stock(&mut tx, &ids).await?,
        debt: debts(&mut tx, &ids, now - UNPAID).await?,
    })
}

#[derive(sqlx::FromRow)]
struct Row<T> {
    total: i64,
    branch_id: Uuid,
    branch_name: String,
    #[sqlx(flatten)]
    what: T,
}

async fn read<T>(
    conn: &mut PgConnection,
    query: QueryAs<'_, Postgres, Row<T>, PgArguments>,
) -> Result<Alert<T>>
where
    T: for<'r> FromRow<'r, PgRow> + Send + Unpin,
{
    let rows = query.fetch_all(conn).await?;
    let count = rows.first().map_or(0, |row| row.total);
    let named = rows.into_iter().map(|row| {
        let branch = BranchName {
            id: row.branch_id,
            name: row.branch_name,
        };
        (branch, row.what)
    });
    Ok(Alert {
        count,
        named: named.collect(),
    })
}

async fn offline(
    conn: &mut PgConnection,
    branches: &[Uuid],
    seen_by: OffsetDateTime,
) -> Result<Alert<SilentTill>> {
    let query = sqlx::query_as(
        "select count(*) over () as total, b.id as branch_id, b.name as branch_name, d.id, d.name, d.last_seen_at,
           d.pending
         from branches b join devices d on d.branch_id = b.id
         where b.id = any($1) and d.revoked_at is null and coalesce(d.last_seen_at, d.created_at) <= $3
         order by coalesce(d.last_seen_at, d.created_at), d.id limit $2",
    );
    read(conn, query.bind(branches).bind(NAMED).bind(seen_by)).await
}

impl FromRow<'_, PgRow> for ShortDrawer {
    fn from_row(row: &PgRow) -> sqlx::Result<Self> {
        use sqlx::Row;
        Ok(Self {
            at: row.try_get("at")?,
            by: Person {
                id: row.try_get("by_user")?,
                name: row.try_get("by_name")?,
            },
            diff_u: row.try_get("diff_u")?,
            diff_l: row.try_get("diff_l")?,
        })
    }
}

async fn short_drawers(
    conn: &mut PgConnection,
    branches: &[Uuid],
    since: OffsetDateTime,
) -> Result<Alert<ShortDrawer>> {
    let query = sqlx::query_as(
        "select count(*) over () as total, b.id as branch_id, b.name as branch_name, s.at, s.by_user,
           u.name as by_name, s.counted_u - s.expected_u as diff_u, s.counted_l - s.expected_l as diff_l
         from branches b join shifts s on s.branch_id = b.id
           left join users u on u.id = s.by_user and u.account_id = b.account_id
         where b.id = any($1) and s.at >= $3 and (s.counted_u < s.expected_u or s.counted_l < s.expected_l)
         order by s.at desc, b.id, s.seq desc limit $2",
    );
    read(conn, query.bind(branches).bind(NAMED).bind(since)).await
}

/// The same rule as `isLow` on the till.
async fn low_stock(conn: &mut PgConnection, branches: &[Uuid]) -> Result<Alert<LowItem>> {
    let query = sqlx::query_as(
        "select count(*) over () as total, b.id as branch_id, b.name as branch_name, i.id, i.name, i.stock, i.min
         from branches b join items i on i.branch_id = b.id
         where b.id = any($1) and i.stock <= i.min
         order by i.stock - i.min, b.id, i.seq limit $2",
    );
    read(conn, query.bind(branches).bind(NAMED)).await
}

/// `settled` is the last move after which the customer owed nothing. It takes all their moves to find, so it comes
/// after the quick look at the last payment, which leaves few customers. That one is only the last to arrive: a till
/// that was offline sends older ones after it, so the latest by its own time is found with the rest.
async fn debts(
    conn: &mut PgConnection,
    branches: &[Uuid],
    unpaid_since: OffsetDateTime,
) -> Result<Alert<Debt>> {
    let query = sqlx::query_as(
        "select count(*) over () as total, b.id as branch_id, b.name as branch_name, c.id, c.name, c.balance, s.rate,
           greatest(owes.paid_at, owes.at) as since
         from branches b join shop_state s on s.branch_id = b.id join customers c on c.branch_id = b.id
           left join lateral (
             select at from customer_moves where branch_id = b.id and customer_id = c.id and amount < 0
             order by seq desc limit 1
           ) paid on true
           cross join lateral (
             select min(at) filter (where seq > coalesce(settled, 0)) as at, max(at) filter (where amount < 0) as paid_at
             from (
               select at, seq, amount, max(seq) filter (where balance <= 0) over () as settled
               from (
                 select at, seq, amount, sum(amount) over (order by seq) as balance
                 from customer_moves where branch_id = b.id and customer_id = c.id
               ) each_move
             ) with_settled
           ) owes
         where b.id = any($1) and c.balance > 0 and (paid.at is null or paid.at <= $3)
           and greatest(owes.paid_at, owes.at) <= $3
         order by c.balance desc, b.id, c.seq limit $2",
    );
    read(conn, query.bind(branches).bind(NAMED).bind(unpaid_since)).await
}
