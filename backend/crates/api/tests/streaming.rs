//! Alone in its program, because it watches how much memory the program takes.
#![allow(clippy::unwrap_used)] // helpers outside #[test] count as code

#[path = "api/support.rs"]
#[allow(dead_code)]
mod support;

use axum::body::Body;
use futures::StreamExt;
use sqlx::PgPool;
use support::{Client, Server};

/// Straight into the table that the file is made from.
const SEED: &str = "
insert into sales (branch_id, seq, sale_id, at, day, hour, by_user, no, total, cost, discount, rate, pay, paid_u, paid_l,
  back_u, back_l, refunded)
select b.id, n + 1000, n::text, t, (t at time zone 'Asia/Beirut')::date, 0, gen_random_uuid(), n, 125, 60, 0, 89500,
  'usd', 125, 0, 0, 0, false
from branches b, generate_series(1, 100000) n, lateral (select timestamptz '2025-12-31 12:00Z' - n * interval '4 min') x (t)";

fn resident_kb() -> usize {
    let status = std::fs::read_to_string("/proc/self/status").unwrap();
    let line = status.lines().find(|l| l.starts_with("VmRSS:")).unwrap();
    line.split_whitespace().nth(1).unwrap().parse().unwrap()
}

struct Download {
    bytes: usize,
    rows: usize,
    most_kb: usize,
}

async fn download(owner: &Client<'_>, days: &str) -> Download {
    let answer = owner
        .open("GET", &format!("/reports/invoices.csv?{days}"), Body::empty())
        .await;
    assert_eq!(answer.status(), 200);
    let mut parts = answer.into_body().into_data_stream();
    let mut seen = Download {
        bytes: 0,
        rows: 0,
        most_kb: 0,
    };
    while let Some(part) = parts.next().await {
        let part = part.unwrap();
        seen.bytes += part.len();
        seen.rows += part.iter().filter(|b| **b == b'\n').count();
        seen.most_kb = seen.most_kb.max(resident_kb());
    }
    seen
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn memory_stays_flat_while_100_000_invoices_are_sent(db: PgPool) {
    let server = Server::new(db);
    let owner = server.owner("03 000 001").await;
    sqlx::query(SEED).execute(&server.db).await.unwrap();
    download(&owner, "from=2025-12-01&to=2025-12-31").await;
    let before = resident_kb();
    let all = download(&owner, "from=2025-01-01&to=2026-01-01").await;
    println!(
        "{} MB, memory from {before} kB to {} kB",
        all.bytes / 1_000_000,
        all.most_kb
    );
    assert_eq!(all.rows, 100_002, "a head, the invoices and the sum");
    assert!(all.bytes > 8_000_000);
    assert!(
        all.most_kb < before + 3_000,
        "{before} kB became {} kB",
        all.most_kb
    );
}
