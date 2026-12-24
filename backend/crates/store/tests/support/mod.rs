//! What a store test starts from.
use mahalli_store::branches::{NewBranch, Opening};
use mahalli_store::{Actor, accounts, branches};
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

/// An account whose owner has the password hash `hash`, and its first branch.
pub async fn a_branch(db: &PgPool) -> (Actor, Uuid) {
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
