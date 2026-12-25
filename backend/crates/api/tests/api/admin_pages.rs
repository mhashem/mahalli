//! The list of accounts when there are thousands.
use std::collections::BTreeSet;
use std::time::{Duration, Instant};

use sqlx::PgPool;

use crate::support::{Client, Server};

/// 5,000 accounts, each with two branches, three people and two tills. One in ten has a till with unsent sales.
const MANY: &str = "
insert into accounts (name, created_at) select 'shop ' || n, now() - n / 10 * interval '1 minute' from generate_series(1, 5000) n;
insert into subscriptions (account_id, trial_ends)
  select id, '2026-01-01 08:00 UTC'::timestamptz + (right(name, 1)::int - 5) * interval '1 day' from accounts;
insert into branches (account_id, name, area) select id, 'b' || n, '' from accounts, generate_series(1, 2) n;
insert into users (account_id, name, role, phone, password_hash)
  select id, 'u' || n, 'owner', '+9617' || lpad((row_number() over ())::text, 7, '0'), 'x' from accounts, generate_series(1, 3) n;
insert into devices (branch_id, name, number, token_hash, last_seen_at, pending)
  select b.id, 'd', 1, sha256(b.id::text::bytea), '2026-01-01 08:00 UTC', case when a.name like '%9' then 51 else 0 end
  from branches b join accounts a on a.id = b.account_id;
analyze;
";

/// Follows `next` to the end and gives how many accounts came. None may come twice.
async fn walk(admin: &Client<'_>, query: &str) -> usize {
    let mut seen = BTreeSet::new();
    let mut next = String::new();
    loop {
        let page = admin.get(&format!("/admin/accounts?{query}{next}")).await.body;
        for account in page["items"].as_array().unwrap() {
            assert!(seen.insert(account["id"].to_string()), "{query}: twice");
        }
        let Some(cursor) = page["next"].as_str() else {
            return seen.len();
        };
        next = format!("&cursor={cursor}");
    }
}

async fn quickest(admin: &Client<'_>, path: &str) -> Duration {
    let mut best = Duration::MAX;
    for _ in 0..8 {
        let start = Instant::now();
        assert_eq!(admin.get(path).await.status, 200);
        best = best.min(start.elapsed());
    }
    println!("{path}: {best:?}");
    best
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn pages_hold_every_account_once(db: PgPool) {
    let server = Server::new(db);
    server.run(MANY).await;
    let admin = server.admin().await;
    for (query, expected) in [
        ("limit=200", 5000),
        ("limit=200&filter=late", 3000),
        ("limit=200&filter=trial", 2000),
        // Those that are late, and those whose number ends in 9
        ("limit=200&filter=attention", 3500),
        ("q=shop%20499", 11),
    ] {
        assert_eq!(walk(&admin, query).await, expected, "{query}");
    }
    for bad in ["cursor=x", "limit=0", "limit=201", "q=%00"] {
        admin
            .get(&format!("/admin/accounts?{bad}"))
            .await
            .refused(400, "bad_request");
    }
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_page_of_5000_accounts_takes_under_100_ms(db: PgPool) {
    // With the connections that the server has, and not those of the test.
    let ours = mahalli_store::pool(db.connect_options().as_ref().clone(), 2);
    let server = Server::new(ours);
    server.run(MANY).await;
    let admin = server.admin().await;
    for path in [
        "/admin/accounts",
        "/admin/accounts?filter=attention",
        "/admin/accounts?filter=late",
        "/admin/accounts?q=shop",
        "/admin/accounts?q=%2B961%2007%20000",
        "/admin/accounts?q=nobody",
    ] {
        let best = quickest(&admin, path).await;
        assert!(best < Duration::from_millis(100), "{path} took {best:?}");
    }
    // It adds every account up.
    let best = quickest(&admin, "/admin/overview").await;
    assert!(best < Duration::from_millis(800), "the overview took {best:?}");
}
