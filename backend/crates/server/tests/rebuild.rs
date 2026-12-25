//! `mahalli rebuild`, run as an operator runs it.
#![allow(clippy::unwrap_used)] // helpers outside #[test] count as code

use std::process::{Command, Output};

use sqlx::PgPool;

const BRANCH: &str = "00000000-0000-0000-0000-0000000000b1";
/// A branch with one event and no read tables, as one from before they were there.
const SEED: &str = "
insert into accounts (id, name) values ('00000000-0000-0000-0000-0000000000a1', 'one');
insert into branches (id, account_id, name, area, last_seq) values
  ('00000000-0000-0000-0000-0000000000b1', '00000000-0000-0000-0000-0000000000a1', 'b', '', 1);
insert into events (branch_id, seq, id, at, by_user, body) values
  ('00000000-0000-0000-0000-0000000000b1', 1, gen_random_uuid(), now(), gen_random_uuid(), '{\"type\": \"rateSet\", \"rate\": 77}');
";

fn mahalli(db: &PgPool, args: &[&str]) -> Output {
    let url = std::env::var("DATABASE_URL").unwrap();
    let (server, _) = url.rsplit_once('/').unwrap();
    let name = db.connect_options().get_database().unwrap().to_owned();
    Command::new(env!("CARGO_BIN_EXE_mahalli"))
        .args(args)
        .env("DATABASE_URL", format!("{server}/{name}"))
        .output()
        .unwrap()
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn the_command_rebuilds_one_branch_or_all(db: PgPool) {
    sqlx::raw_sql(SEED).execute(&db).await.unwrap();
    for args in [&["rebuild", BRANCH][..], &["rebuild"]] {
        sqlx::query("delete from shop_state").execute(&db).await.unwrap();
        let done = mahalli(&db, args);
        assert!(done.status.success(), "{done:?}");
        let rate: i64 = sqlx::query_scalar("select rate from shop_state")
            .fetch_one(&db)
            .await
            .unwrap();
        assert_eq!(rate, 77, "{args:?}");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_mistyped_command_does_not_start_a_server(db: PgPool) {
    for args in [
        &["rebuild", "00000000-0000-0000-0000-0000000000b2"][..],
        &["rebuild", "b1"],
        &["rebuilt"],
    ] {
        assert!(!mahalli(&db, args).status.success(), "{args:?}");
    }
}
