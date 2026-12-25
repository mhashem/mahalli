//! The accounts as platform admins see them: how they are connected and what they pay, never what they sell.
use serde_json::json;
use sqlx::{PgExecutor, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::admins::Admin;
use crate::devices::Device;
use crate::subscriptions::Terms;
use crate::{Error, Result, audit};

/// Which accounts to give. The default is all of them.
#[derive(Default)]
pub struct Wanted {
    pub id: Option<Uuid>,
    /// Part of a name.
    pub name: Option<String>,
    /// Digits of a phone; an account that fits `name` or this is found.
    pub phone: Option<String>,
    pub filter: Option<Filter>,
    /// The last account of the page before.
    pub after: Option<Uuid>,
    pub limit: Option<i64>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Filter {
    Attention,
    Trial,
    Late,
}

impl Filter {
    const fn as_str(self) -> &'static str {
        match self {
            Self::Attention => "attention",
            Self::Trial => "trial",
            Self::Late => "late",
        }
    }
}

/// Only what is in use counts: active branches and users, and tills of active branches that are not revoked.
#[derive(Debug, sqlx::FromRow)]
pub struct AccountInfo {
    pub id: Uuid,
    pub name: String,
    pub active: bool,
    /// Of the first active owner.
    pub phone: Option<String>,
    pub branches: i64,
    pub users: i64,
    pub devices: i64,
    /// Tills seen within the last hour.
    pub devices_online: i64,
    pub last_seen_at: Option<OffsetDateTime>,
    pub pending: i64,
    /// A till was not seen for 24 hours.
    pub offline: bool,
    /// A till has more than 50 events that did not reach us.
    pub unsent: bool,
    #[sqlx(flatten)]
    pub terms: Terms,
}

/// First it finds which accounts are on the page, then it adds up what each of those has.
/// `greatest` passes over a null. "Late" here is `domain::subscription::status`, written for a filter.
/// The lists after `in` do not depend on the account, so PostgreSQL makes each once and only when it is asked for.
const ACCOUNTS: &str = "with page as materialized (
       select a.id, a.name, a.active, a.created_at, s.trial_ends, s.paid_until, s.discount_pct,
         s.discount_until, s.plan_id
       from accounts a
       join subscriptions s on s.account_id = a.id
       cross join lateral (select $1 >= greatest(s.trial_ends, s.paid_until) as late) l
       where ($2::uuid is null or a.id = $2)
         and (($3::text is null and $4::text is null)
           or strpos(lower(a.name), lower($3)) > 0
           or a.id in (select account_id from users where strpos(phone, $4) > 0))
         and case $5::text
           when 'trial' then $1 < s.trial_ends
           when 'late' then l.late
           when 'attention' then l.late or a.id in (
             select b.account_id from devices d join branches b on b.id = d.branch_id
             where b.active and d.revoked_at is null
               and (d.pending > 50 or coalesce(d.last_seen_at, d.created_at) <= $1 - interval '24 hours'))
           else true end
         and ($6::uuid is null
           or (a.created_at, a.id) < (select created_at, id from accounts where id = $6))
       order by a.created_at desc, a.id desc
       limit $7
     )
     select a.id, a.name, a.active, u.phone, b.branches, u.users, d.*, a.trial_ends, a.paid_until,
       a.discount_pct, a.discount_until, a.plan_id, p.name as plan_name, p.base_cents,
       p.per_branch_cents, p.per_user_cents
     from page a
     left join plans p on p.id = a.plan_id
     cross join lateral (
       select count(*) as branches from branches where account_id = a.id and active
     ) b
     cross join lateral (
       select count(*) as users,
         (array_agg(phone order by created_at, id) filter (where role = 'owner'))[1] as phone
       from users where account_id = a.id and active
     ) u
     cross join lateral (
       select count(*) as devices,
         count(*) filter (where last_seen_at > $1 - interval '1 hour') as devices_online,
         max(last_seen_at) as last_seen_at,
         coalesce(sum(pending), 0)::bigint as pending,
         coalesce(bool_or(coalesce(last_seen_at, d.created_at) <= $1 - interval '24 hours'), false) as offline,
         coalesce(bool_or(pending > 50), false) as unsent
       from devices d join branches on branches.id = d.branch_id
       where branches.account_id = a.id and branches.active and d.revoked_at is null
     ) d
     order by a.created_at desc, a.id desc";

/// Newest first.
pub async fn list(db: impl PgExecutor<'_>, wanted: &Wanted, now: OffsetDateTime) -> Result<Vec<AccountInfo>> {
    let accounts = sqlx::query_as(ACCOUNTS)
        .bind(now)
        .bind(wanted.id)
        .bind(&wanted.name)
        .bind(&wanted.phone)
        .bind(wanted.filter.map(Filter::as_str))
        .bind(wanted.after)
        .bind(wanted.limit)
        .fetch_all(db)
        .await?;
    Ok(accounts)
}

pub async fn find(db: impl PgExecutor<'_>, id: Uuid, now: OffsetDateTime) -> Result<AccountInfo> {
    let wanted = Wanted {
        id: Some(id),
        ..Wanted::default()
    };
    list(db, &wanted, now).await?.pop().ok_or(Error::NotFound)
}

#[derive(Debug, sqlx::FromRow)]
pub struct Branch {
    pub id: Uuid,
    pub name: String,
    pub area: String,
    pub active: bool,
}

pub async fn branches(db: &PgPool, account_id: Uuid) -> Result<Vec<Branch>> {
    let branches = sqlx::query_as(
        "select id, name, area, active from branches where account_id = $1 order by created_at, id",
    )
    .bind(account_id)
    .fetch_all(db)
    .await?;
    Ok(branches)
}

/// Every till of the account, with the branch it is in.
pub async fn devices(db: &PgPool, account_id: Uuid) -> Result<Vec<(Uuid, Device)>> {
    #[derive(sqlx::FromRow)]
    struct Row {
        branch_id: Uuid,
        #[sqlx(flatten)]
        device: Device,
    }
    let rows: Vec<Row> = sqlx::query_as(
        "select d.branch_id, d.id, d.name, d.number, d.last_seen_at, d.pending, d.version,
           d.revoked_at is not null as revoked
         from devices d join branches b on b.id = d.branch_id where b.account_id = $1 order by d.number",
    )
    .bind(account_id)
    .fetch_all(db)
    .await?;
    Ok(rows.into_iter().map(|r| (r.branch_id, r.device)).collect())
}

/// Lets an account in or keeps it out. Its tills go on either way.
pub async fn set_active(db: &PgPool, admin: &Admin, id: Uuid, active: bool) -> Result<()> {
    let mut tx = db.begin().await?;
    let changed = sqlx::query("update accounts set active = $2 where id = $1")
        .bind(id)
        .bind(active)
        .execute(&mut *tx)
        .await?;
    if changed.rows_affected() == 0 {
        return Err(Error::NotFound);
    }
    let details = json!({ "active": active });
    audit::record_ours(&mut tx, Some(admin), Some(id), "account_changed", id, details).await?;
    tx.commit().await?;
    Ok(())
}
