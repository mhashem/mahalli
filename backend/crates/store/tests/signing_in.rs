//! A password is checked first and used later. In between the owner may have changed it.
#![allow(clippy::unwrap_used)]

mod support;

use std::time::Duration;

use mahalli_store::{Error, credentials, sessions};
use sqlx::PgPool;
use time::OffsetDateTime;

use support::a_branch;

const TOKEN: [u8; 32] = [7; 32];

async fn start(db: &PgPool, user: uuid::Uuid, checked: &str) -> Result<(), Error> {
    let now = OffsetDateTime::now_utc();
    sessions::start(db, &TOKEN, user, checked, now, now + Duration::from_secs(60)).await
}

async fn count(db: &PgPool) -> i64 {
    sqlx::query_scalar("select count(*) from sessions")
        .fetch_one(db)
        .await
        .unwrap()
}

#[sqlx::test]
async fn a_session_needs_the_password_that_was_checked(db: PgPool) {
    let (owner, _) = a_branch(&db).await;
    assert!(matches!(
        start(&db, owner.user_id, "older hash").await,
        Err(Error::PasswordChanged)
    ));
    assert_eq!(count(&db).await, 0);
    start(&db, owner.user_id, "hash").await.unwrap();
    assert_eq!(count(&db).await, 1);
}

#[sqlx::test]
async fn a_session_is_not_for_a_user_turned_off(db: PgPool) {
    let (owner, _) = a_branch(&db).await;
    sqlx::query("update users set active = false")
        .execute(&db)
        .await
        .unwrap();
    assert!(matches!(
        start(&db, owner.user_id, "hash").await,
        Err(Error::PasswordChanged)
    ));
}

#[sqlx::test]
async fn a_sign_in_waits_for_a_reset_under_way_and_then_fails(db: PgPool) {
    let (owner, _) = a_branch(&db).await;
    let mut reset = db.begin().await.unwrap();
    sqlx::query("update users set password_hash = 'new hash'")
        .execute(&mut *reset)
        .await
        .unwrap();
    let pool = db.clone();
    let sign_in = tokio::spawn(async move { start(&pool, owner.user_id, "hash").await });
    tokio::time::sleep(Duration::from_millis(200)).await;
    assert!(!sign_in.is_finished(), "it must wait to see what the reset does");
    reset.commit().await.unwrap();
    assert!(matches!(sign_in.await.unwrap(), Err(Error::PasswordChanged)));
    assert_eq!(count(&db).await, 0);
}

#[sqlx::test]
async fn a_new_password_replaces_only_the_one_that_was_checked(db: PgPool) {
    let (owner, _) = a_branch(&db).await;
    let late = credentials::replace(&db, &owner, "older hash", "mine", &TOKEN).await;
    assert!(matches!(late, Err(Error::PasswordChanged)));
    assert_eq!(
        credentials::of_actor(&db, &owner).await.unwrap().password_hash,
        "hash"
    );
    credentials::replace(&db, &owner, "hash", "mine", &TOKEN)
        .await
        .unwrap();
    assert_eq!(
        credentials::of_actor(&db, &owner).await.unwrap().password_hash,
        "mine"
    );
}
