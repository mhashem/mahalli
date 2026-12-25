use mahalli_domain::access::Role;
use serde_json::json;
use sqlx::{PgConnection, PgExecutor, PgPool};
use uuid::Uuid;

use crate::{Actor, Error, Result, audit, sessions};

/// PBKDF2 of a pin with its salt, checked on the till without a network.
pub struct Pin {
    pub salt: [u8; 16],
    pub hash: [u8; 32],
}

pub struct NewUser {
    pub name: String,
    pub role: Role,
    pub phone: Option<String>,
    pub password_hash: Option<String>,
    pub pin: Option<Pin>,
    pub branch_ids: Vec<Uuid>,
}

#[derive(Default)]
pub struct Change {
    pub name: Option<String>,
    pub role: Option<Role>,
    pub phone: Option<String>,
    pub password_hash: Option<String>,
    pub pin: Option<Pin>,
    pub branch_ids: Option<Vec<Uuid>>,
    pub active: Option<bool>,
}

#[derive(Debug, sqlx::FromRow)]
pub struct User {
    pub id: Uuid,
    pub name: String,
    #[sqlx(try_from = "String")]
    pub role: Role,
    pub phone: Option<String>,
    pub active: bool,
    pub has_pin: bool,
    /// Empty for an owner, who reaches every branch.
    pub branch_ids: Vec<Uuid>,
}

pub async fn list(db: &PgPool, actor: &Actor) -> Result<Vec<User>> {
    select(db, actor, None).await
}

async fn select(db: impl PgExecutor<'_>, actor: &Actor, only: Option<Uuid>) -> Result<Vec<User>> {
    let users = sqlx::query_as(
        "select u.id, u.name, u.role, u.phone, u.active, u.pin_hash is not null as has_pin,
           array(select g.branch_id from user_branches g where g.user_id = u.id order by 1) as branch_ids
         from users u where u.account_id = $1 and ($2::uuid is null or u.id = $2)
         order by u.created_at, u.id",
    )
    .bind(actor.account_id)
    .bind(only)
    .fetch_all(db)
    .await?;
    Ok(users)
}

/// Someone who can sign in at the tills of a branch. Salt and hash are lower-case hex.
#[derive(Debug, sqlx::FromRow)]
pub struct TillUser {
    pub id: Uuid,
    pub name: String,
    #[sqlx(try_from = "String")]
    pub role: Role,
    pub pin_salt: String,
    pub pin_hash: String,
}

/// The active users of a branch who have a pin, oldest first.
pub async fn at_till(db: &PgPool, branch_id: Uuid) -> Result<Vec<TillUser>> {
    let users = sqlx::query_as(
        "select u.id, u.name, u.role, encode(u.pin_salt, 'hex') as pin_salt, encode(u.pin_hash, 'hex') as pin_hash
         from branches b join users u on u.account_id = b.account_id
         where b.id = $1 and u.active and u.pin_hash is not null
           and (u.role = 'owner' or exists (select from user_branches g where g.user_id = u.id and g.branch_id = b.id))
         order by u.created_at, u.id",
    )
    .bind(branch_id)
    .fetch_all(db)
    .await?;
    Ok(users)
}

pub async fn create(db: &PgPool, actor: &Actor, new: &NewUser) -> Result<User> {
    let mut tx = db.begin().await?;
    let id = sqlx::query_scalar(
        "insert into users (account_id, name, role, phone, password_hash, pin_salt, pin_hash)
         values ($1, $2, $3, $4, $5, $6, $7) returning id",
    )
    .bind(actor.account_id)
    .bind(&new.name)
    .bind(new.role.as_str())
    .bind(&new.phone)
    .bind(&new.password_hash)
    .bind(new.pin.as_ref().map(|p| p.salt))
    .bind(new.pin.as_ref().map(|p| p.hash))
    .fetch_one(&mut *tx)
    .await?;
    give_branches(&mut tx, actor, id, &new.branch_ids).await?;
    audit::record(&mut tx, actor, "user_added", id, json!({ "role": new.role })).await?;
    let user = one(&mut tx, actor, id).await?;
    tx.commit().await?;
    Ok(user)
}

pub async fn update(db: &PgPool, actor: &Actor, id: Uuid, change: &Change) -> Result<User> {
    let mut tx = db.begin().await?;
    lock_people(&mut tx, actor).await?;
    let user = apply(&mut tx, actor, id, change).await?;
    keep_an_owner(&mut tx, actor).await?;
    if !user.active || !user.role.uses_portal() || change.password_hash.is_some() {
        sessions::end_all(&mut tx, id).await?;
    }
    audit::record(
        &mut tx,
        actor,
        "user_changed",
        id,
        json!({ "changed": change.fields() }),
    )
    .await?;
    tx.commit().await?;
    Ok(user)
}

impl Change {
    fn fields(&self) -> Vec<&'static str> {
        [
            ("name", self.name.is_some()),
            ("role", self.role.is_some()),
            ("phone", self.phone.is_some()),
            ("password", self.password_hash.is_some()),
            ("pin", self.pin.is_some()),
            ("branchIds", self.branch_ids.is_some()),
            ("active", self.active.is_some()),
        ]
        .into_iter()
        .filter_map(|(name, changed)| changed.then_some(name))
        .collect()
    }
}

/// One change of an account's people at a time: two owners who leave at once must not both succeed.
async fn lock_people(conn: &mut PgConnection, actor: &Actor) -> Result<()> {
    sqlx::query("select from accounts where id = $1 for no key update")
        .bind(actor.account_id)
        .execute(conn)
        .await?;
    Ok(())
}

async fn apply(conn: &mut PgConnection, actor: &Actor, id: Uuid, change: &Change) -> Result<User> {
    write_fields(conn, actor, id, change).await?;
    if let Some(branch_ids) = &change.branch_ids {
        give_branches(conn, actor, id, branch_ids).await?;
    }
    one(conn, actor, id).await
}

async fn write_fields(conn: &mut PgConnection, actor: &Actor, id: Uuid, change: &Change) -> Result<()> {
    // A cashier has no password: becoming one drops the old, and being sent a new one is refused by the schema.
    sqlx::query(
        "update users set name = coalesce($3, name), role = coalesce($4, role), phone = coalesce($5, phone),
           password_hash = case when coalesce($4, role) = 'cashier' then $6 else coalesce($6, password_hash) end,
           pin_salt = coalesce($7, pin_salt), pin_hash = coalesce($8, pin_hash), active = coalesce($9, active)
         where id = $1 and account_id = $2",
    )
    .bind(id)
    .bind(actor.account_id)
    .bind(&change.name)
    .bind(change.role.map(Role::as_str))
    .bind(&change.phone)
    .bind(&change.password_hash)
    .bind(change.pin.as_ref().map(|p| p.salt))
    .bind(change.pin.as_ref().map(|p| p.hash))
    .bind(change.active)
    .execute(&mut *conn)
    .await?;
    sqlx::query(
        "delete from user_branches g using users u
         where u.id = $1 and u.account_id = $2 and u.role = 'owner' and g.user_id = u.id",
    )
    .bind(id)
    .bind(actor.account_id)
    .execute(conn)
    .await?;
    Ok(())
}

/// Replaces the branches of a user. An id that is not a branch of this account is `NotFound`.
async fn give_branches(conn: &mut PgConnection, actor: &Actor, user_id: Uuid, ids: &[Uuid]) -> Result<()> {
    let known: bool = sqlx::query_scalar(
        "select not exists (
           select from unnest($2::uuid[]) as wanted (id)
           where not exists (select from branches b where b.id = wanted.id and b.account_id = $1)
         )",
    )
    .bind(actor.account_id)
    .bind(ids)
    .fetch_one(&mut *conn)
    .await?;
    if !known {
        return Err(Error::NotFound);
    }
    sqlx::query("delete from user_branches where user_id = $1 and account_id = $2")
        .bind(user_id)
        .bind(actor.account_id)
        .execute(&mut *conn)
        .await?;
    sqlx::query(
        "insert into user_branches (user_id, branch_id, account_id)
         select distinct u.id, wanted.id, u.account_id from users u, unnest($3::uuid[]) as wanted (id)
         where u.id = $1 and u.account_id = $2 and u.role <> 'owner'",
    )
    .bind(user_id)
    .bind(actor.account_id)
    .bind(ids)
    .execute(conn)
    .await?;
    Ok(())
}

async fn keep_an_owner(conn: &mut PgConnection, actor: &Actor) -> Result<()> {
    let kept: bool = sqlx::query_scalar(
        "select exists (select from users where account_id = $1 and role = 'owner' and active)",
    )
    .bind(actor.account_id)
    .fetch_one(conn)
    .await?;
    if kept { Ok(()) } else { Err(Error::LastOwner) }
}

async fn one(conn: &mut PgConnection, actor: &Actor, id: Uuid) -> Result<User> {
    select(conn, actor, Some(id)).await?.pop().ok_or(Error::NotFound)
}

/// Whether anyone has this phone, on any account, also someone who is turned off.
pub async fn has_phone(db: &PgPool, phone: &str) -> Result<bool> {
    let has = sqlx::query_scalar("select exists (select from users where phone = $1)")
        .bind(phone)
        .fetch_one(db)
        .await?;
    Ok(has)
}
