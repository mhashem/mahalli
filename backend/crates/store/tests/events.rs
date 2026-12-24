#![allow(clippy::unwrap_used)]

use futures::future::join_all;
use mahalli_store::branches::{NewBranch, Opening};
use mahalli_store::{Actor, accounts, branches, events};
use serde_json::json;
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

async fn a_branch(db: &PgPool) -> (Actor, Uuid) {
    let account = accounts::NewAccount {
        account: "account".into(),
        name: "owner".into(),
        phone: "+9613000001".into(),
        password_hash: "hash".into(),
        branch: NewBranch {
            name: "branch".into(),
            area: String::new(),
            opening: Opening {
                rate: 89_500,
                open_u: 0,
                open_l: 0,
            },
        },
    };
    let actor = accounts::open(db, &account, OffsetDateTime::now_utc())
        .await
        .unwrap();
    let branch = branches::list(db, &actor).await.unwrap()[0].id;
    (actor, branch)
}

#[sqlx::test]
async fn events_added_at_once_get_every_number_once(db: PgPool) {
    let (actor, branch) = a_branch(&db).await;
    let add = async |n: i64| {
        let bodies = [
            json!({ "type": "rateSet", "rate": n }),
            json!({ "type": "rateSet", "rate": n + 1 }),
        ];
        let mut tx = db.begin().await.unwrap();
        events::append(&mut tx, branch, actor.user_id, OffsetDateTime::now_utc(), &bodies)
            .await
            .unwrap();
        // Every third one changes its mind: its numbers must go to the next.
        if n % 3 == 0 {
            tx.rollback().await.unwrap()
        } else {
            tx.commit().await.unwrap()
        }
    };
    join_all((1..=12).map(|n| add(n * 10 + n % 3))).await;

    let seqs: Vec<i64> = sqlx::query_scalar("select seq from events order by seq")
        .fetch_all(&db)
        .await
        .unwrap();
    assert_eq!(seqs, (1..=i64::try_from(seqs.len()).unwrap()).collect::<Vec<_>>());
    assert!(seqs.len() > 1);
    let in_order: bool = sqlx::query_scalar(
        "select bool_and((b.body->>'rate')::int = (a.body->>'rate')::int + 1)
         from events a join events b on b.seq = a.seq + 1 where a.seq > 1 and a.seq % 2 = 0",
    )
    .fetch_one(&db)
    .await
    .unwrap();
    assert!(in_order, "the events of one call stay together and in order");
}
