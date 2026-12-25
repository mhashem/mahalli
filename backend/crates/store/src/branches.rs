use mahalli_domain::access::{self, Member, Role};
use mahalli_domain::event::Body;
use serde_json::json;
use sqlx::{PgConnection, PgExecutor, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::{Actor, Error, Result, audit, events};

pub struct NewBranch {
    pub name: String,
    pub area: String,
    pub opening: Opening,
}

/// Lira for a dollar, and what is in the drawer on the first day: cents and lira.
pub struct Opening {
    pub rate: i64,
    pub open_u: i64,
    pub open_l: i64,
}

#[derive(Default)]
pub struct Change {
    pub name: Option<String>,
    pub area: Option<String>,
    pub active: Option<bool>,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Branch {
    pub id: Uuid,
    pub name: String,
    pub area: String,
    pub active: bool,
    pub timezone: String,
    pub devices: i64,
    pub last_seen_at: Option<OffsetDateTime>,
}

/// The branches this user reaches, oldest first.
pub async fn list(db: &PgPool, actor: &Actor) -> Result<Vec<Branch>> {
    select(db, actor, None).await
}

/// Those of `list`, or the one with this id if it is among them.
pub(crate) async fn select(
    db: impl PgExecutor<'_>,
    actor: &Actor,
    only: Option<Uuid>,
) -> Result<Vec<Branch>> {
    let branches = sqlx::query_as(
        "select b.id, b.name, b.area, b.active, b.timezone, d.devices, d.last_seen_at
         from branches b cross join lateral (
           select count(*) filter (where revoked_at is null) as devices, max(last_seen_at) as last_seen_at
           from devices where branch_id = b.id
         ) d
         where b.account_id = $1 and ($4::uuid is null or b.id = $4)
           and ($3 or exists (select from user_branches g where g.user_id = $2 and g.branch_id = b.id))
         order by b.created_at, b.id",
    )
    .bind(actor.account_id)
    .bind(actor.user_id)
    .bind(actor.role == Role::Owner)
    .bind(only)
    .fetch_all(db)
    .await?;
    Ok(branches)
}

/// Stops with `NotFound` for a branch of another account and `Forbidden` for one not given to this user.
/// Everything that takes a branch id from a request goes through here first.
pub async fn check_access(db: impl PgExecutor<'_>, actor: &Actor, branch_id: Uuid) -> Result<()> {
    let found: Option<(Uuid, Vec<Uuid>)> = sqlx::query_as(
        "select b.account_id, array(select g.branch_id from user_branches g where g.user_id = $2)
         from branches b where b.id = $1",
    )
    .bind(branch_id)
    .bind(actor.user_id)
    .fetch_optional(db)
    .await?;
    let (account, given) = found.ok_or(Error::NotFound)?;
    let member = Member {
        account: actor.account_id,
        role: actor.role,
        branches: given,
    };
    Ok(member.may_see(access::Branch {
        account,
        id: branch_id,
    })?)
}

pub async fn create(
    db: &PgPool,
    actor: &Actor,
    new: &NewBranch,
    copy_items_from: Option<Uuid>,
    now: OffsetDateTime,
) -> Result<Branch> {
    let mut tx = db.begin().await?;
    if let Some(source) = copy_items_from {
        check_access(&mut *tx, actor, source).await?;
    }
    let id = open(&mut tx, actor, new, copy_items_from, now).await?;
    let branch = one(&mut tx, actor, id).await?;
    tx.commit().await?;
    Ok(branch)
}

/// Adds the branch with its first events, so a till that syncs for the first time learns the rate, the
/// drawer and the items from the same list as everything else.
pub(crate) async fn open(
    conn: &mut PgConnection,
    actor: &Actor,
    new: &NewBranch,
    copy_items_from: Option<Uuid>,
    now: OffsetDateTime,
) -> Result<Uuid> {
    let id =
        sqlx::query_scalar("insert into branches (account_id, name, area) values ($1, $2, $3) returning id")
            .bind(actor.account_id)
            .bind(&new.name)
            .bind(&new.area)
            .fetch_one(&mut *conn)
            .await?;
    let mut first = vec![opened(new)];
    if let Some(source) = copy_items_from {
        first.extend(events::saved_items(conn, source).await?);
    }
    events::append(conn, id, actor.user_id, now, first).await?;
    audit::record(
        conn,
        actor,
        "branch_added",
        id,
        json!({ "itemsFrom": copy_items_from }),
    )
    .await?;
    Ok(id)
}

fn opened(new: &NewBranch) -> Body {
    let Opening { rate, open_u, open_l } = new.opening;
    Body::BranchOpened {
        name: new.name.clone(),
        rate,
        open_u,
        open_l,
    }
}

pub async fn update(db: &PgPool, actor: &Actor, id: Uuid, change: &Change) -> Result<Branch> {
    let mut tx = db.begin().await?;
    sqlx::query(
        "update branches set name = coalesce($3, name), area = coalesce($4, area), active = coalesce($5, active)
         where id = $1 and account_id = $2",
    )
    .bind(id)
    .bind(actor.account_id)
    .bind(&change.name)
    .bind(&change.area)
    .bind(change.active)
    .execute(&mut *tx)
    .await?;
    let branch = one(&mut tx, actor, id).await?;
    let details = json!({ "name": change.name, "area": change.area, "active": change.active });
    audit::record(&mut tx, actor, "branch_changed", id, details).await?;
    tx.commit().await?;
    Ok(branch)
}

async fn one(conn: &mut PgConnection, actor: &Actor, id: Uuid) -> Result<Branch> {
    select(conn, actor, Some(id)).await?.pop().ok_or(Error::NotFound)
}
