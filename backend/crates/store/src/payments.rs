//! What accounts paid, and the launch offer that the first of them get.
use serde_json::json;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::admins::Admin;
use crate::{Error, Result, audit};

pub struct NewPayment {
    /// Made by the caller, so a payment sent again is the same payment.
    pub id: Uuid,
    pub amount_cents: i64,
    pub months: i32,
    pub note: String,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Payment {
    pub id: Uuid,
    pub amount_cents: i64,
    pub months: i32,
    pub note: String,
    pub at: OffsetDateTime,
    pub paid_until: OffsetDateTime,
    pub by_name: String,
}

#[derive(Debug, sqlx::FromRow)]
pub struct Offer {
    pub places: i32,
    pub taken: i32,
    pub discount_pct: i32,
    /// How long the discount lasts.
    pub months: i32,
}

pub struct OfferChange {
    pub places: Option<i32>,
    pub discount_pct: Option<i32>,
    pub months: Option<i32>,
}

/// Newest first.
pub async fn list(db: &PgPool, account_id: Uuid) -> Result<Vec<Payment>> {
    let known: bool = sqlx::query_scalar("select exists (select from accounts where id = $1)")
        .bind(account_id)
        .fetch_one(db)
        .await?;
    if !known {
        return Err(Error::NotFound);
    }
    let payments = sqlx::query_as(
        "select p.id, p.amount_cents, p.months, p.note, p.at, p.paid_until, a.name as by_name
         from payments p join platform_admins a on a.id = p.by_admin
         where p.account_id = $1 order by p.at desc, p.paid_until desc",
    )
    .bind(account_id)
    .fetch_all(db)
    .await?;
    Ok(payments)
}

/// Writes the payment down and moves `paid_until` on by its months. The subscription stays locked until the
/// end, so two payments of one account add up, and only one of them is the first.
pub async fn add(
    db: &PgPool,
    admin: &Admin,
    account_id: Uuid,
    new: &NewPayment,
    now: OffsetDateTime,
) -> Result<()> {
    let mut tx = db.begin().await?;
    let locked = sqlx::query("select from subscriptions where account_id = $1 for update")
        .bind(account_id)
        .execute(&mut *tx)
        .await?;
    if locked.rows_affected() == 0 {
        return Err(Error::NotFound);
    }
    let (sent_before, first): (bool, bool) = sqlx::query_as(
        "select coalesce(bool_or(id = $2), false), count(*) = 0 from payments where account_id = $1",
    )
    .bind(account_id)
    .bind(new.id)
    .fetch_one(&mut *tx)
    .await?;
    if sent_before {
        return Ok(());
    }
    let offer = first && take_a_place(&mut tx, account_id, now).await?;
    write(&mut tx, admin, account_id, new, now).await?;
    let details = json!({ "amountCents": new.amount_cents, "months": new.months, "offer": offer });
    audit::record_ours(
        &mut tx,
        Some(admin),
        Some(account_id),
        "payment_added",
        new.id,
        details,
    )
    .await?;
    tx.commit().await?;
    Ok(())
}

/// The new months begin where the paid ones or the trial end, or now if both are over. They end on the day of the
/// month that the account began to pay from, or on the last of a shorter month: 31 January, 28 February, 31 March.
async fn write(
    conn: &mut PgConnection,
    admin: &Admin,
    account_id: Uuid,
    new: &NewPayment,
    now: OffsetDateTime,
) -> Result<()> {
    sqlx::query(
        "with starts as (
           select greatest($6, trial_ends, paid_until) as start,
             case when paid_until >= greatest($6, trial_ends) then paid_day end as kept_day
           from subscriptions where account_id = $2
         ), ends as (
           select coalesce(kept_day, extract(day from start)::smallint) as day,
             start + make_interval(months => $4) as day_or_before,
             extract(day from date_trunc('month', start) + make_interval(months => $4 + 1, days => -1)) as last_day
           from starts
         ), paid as (
           update subscriptions
           set paid_day = day,
             paid_until = day_or_before
               + make_interval(days => (least(day, last_day) - extract(day from day_or_before))::int)
           from ends where account_id = $2 returning paid_until
         )
         insert into payments (id, account_id, amount_cents, months, note, at, by_admin, paid_until)
         select $1, $2, $3, $4, $5, $6, $7, paid_until from paid",
    )
    .bind(new.id)
    .bind(account_id)
    .bind(new.amount_cents)
    .bind(new.months)
    .bind(&new.note)
    .bind(now)
    .bind(admin.id)
    .execute(conn)
    .await?;
    Ok(())
}

/// Gives the account the offer's discount if a place is left. The offer's row stays locked until the payment
/// is written, so no more accounts than places can have it. A discount agreed with an account stays, and
/// takes no place.
async fn take_a_place(conn: &mut PgConnection, account_id: Uuid, now: OffsetDateTime) -> Result<bool> {
    let taken = sqlx::query(
        "with place as (
           update launch_offer set taken = taken + 1
           where taken < places and not exists (
             select from subscriptions where account_id = $1 and discount_pct > 0 and discount_until > $2
           )
           returning discount_pct, months
         )
         update subscriptions s set discount_pct = place.discount_pct,
           discount_until = greatest($2, s.trial_ends, s.paid_until) + make_interval(months => place.months)
         from place where s.account_id = $1",
    )
    .bind(account_id)
    .bind(now)
    .execute(conn)
    .await?;
    Ok(taken.rows_affected() == 1)
}

pub async fn offer(db: &PgPool) -> Result<Offer> {
    let offer = sqlx::query_as("select places, taken, discount_pct, months from launch_offer")
        .fetch_one(db)
        .await?;
    Ok(offer)
}

/// For the first payments from now on. Discounts already given stay as they were.
pub async fn change_offer(db: &PgPool, admin: &Admin, change: &OfferChange) -> Result<Offer> {
    let mut tx = db.begin().await?;
    let offer: Offer = sqlx::query_as(
        "update launch_offer set places = coalesce($1, places), discount_pct = coalesce($2, discount_pct),
           months = coalesce($3, months)
         returning places, taken, discount_pct, months",
    )
    .bind(change.places)
    .bind(change.discount_pct)
    .bind(change.months)
    .fetch_one(&mut *tx)
    .await?;
    let details =
        json!({ "limit": change.places, "discountPct": change.discount_pct, "months": change.months });
    // There is only one offer, so it has no id to write down.
    audit::record_ours(&mut tx, Some(admin), None, "offer_changed", Uuid::nil(), details).await?;
    tx.commit().await?;
    Ok(offer)
}
