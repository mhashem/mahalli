//! `mahalli rebuild [branch-id]`: makes the tables that reports read again from the events, for one branch or all.
//! It can run while the server does; tills of the branch it is at try again a little later.
use std::env;

use anyhow::{Context, bail};
use mahalli_store::read_tables;

use crate::{config, setting};

pub async fn run() -> anyhow::Result<()> {
    let args: Vec<String> = env::args().skip(2).collect();
    let one = match args.as_slice() {
        [] => None,
        [branch] => Some(branch.parse().context("not a branch id")?),
        _ => bail!("usage: mahalli rebuild [branch-id]"),
    };
    let database = config::database_options(setting).map_err(anyhow::Error::msg)?;
    let db = mahalli_store::pool(database, 1);
    mahalli_store::migrate(&db)
        .await
        .context("cannot prepare the database")?;
    let branches = match one {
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
