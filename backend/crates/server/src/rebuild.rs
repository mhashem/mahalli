//! `mahalli rebuild [branch-id]`: makes the tables that reports read again from the events. It can run while the
//! server does.
use std::env;

use anyhow::{Context, bail};
use mahalli_store::{PgConnectOptions, read_tables};
use uuid::Uuid;

pub async fn run() -> anyhow::Result<()> {
    let arguments: Vec<String> = env::args().skip(2).collect();
    let only: Option<Uuid> = match &arguments[..] {
        [] => None,
        [branch] => Some(branch.parse().context("not a branch id")?),
        _ => bail!("usage: mahalli rebuild [branch-id]"),
    };
    let database: PgConnectOptions = env::var("DATABASE_URL")
        .context("DATABASE_URL is not set")?
        .parse()
        .ok()
        .context("DATABASE_URL must look like postgres://user:password@host:5432/name")?;
    let db = mahalli_store::pool(database, 1);
    mahalli_store::migrate(&db)
        .await
        .context("cannot prepare the database")?;
    let branches = match only {
        Some(branch) => vec![branch],
        None => read_tables::branches(&db).await?,
    };
    for branch in branches {
        read_tables::rebuild(&db, branch)
            .await
            .with_context(|| format!("cannot rebuild branch {branch}"))?;
        println!("rebuilt {branch}");
    }
    Ok(())
}
