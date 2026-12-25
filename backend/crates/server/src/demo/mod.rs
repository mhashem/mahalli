//! `mahalli demo [--beside-others]`: a shop to look at, with two branches, people and a month of sales. All of it
//! goes through the same API that tills and the portal use, so it obeys every rule that a real shop does.
mod caller;
mod dice;
mod evening;
mod month;
mod shop;

use std::env;

use anyhow::{Context, bail};
use mahalli_api::{AppState, Clock};
use mahalli_domain::phone::Phone;
use mahalli_store::{PgPool, accounts, users};
use time::OffsetDateTime;

use crate::{admin, config, setting};

const USAGE: &str = "usage: mahalli demo [--beside-others]
Fills a demo account. Its password is asked for, or taken from MAHALLI_DEMO_PASSWORD, and never printed.
It refuses a database that holds other accounts, unless --beside-others says that this is meant.";

pub async fn run() -> anyhow::Result<()> {
    let args: Vec<String> = env::args().skip(2).collect();
    let beside_others = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [] => false,
        ["--beside-others"] => true,
        _ => bail!(USAGE),
    };
    let database = config::database_options(setting).map_err(anyhow::Error::msg)?;
    let db = mahalli_store::pool(database, 2);
    // Before the migrations: a database that is not for the demo stays exactly as it is.
    check_room(&db, beside_others).await?;
    let password = admin::password("MAHALLI_DEMO_PASSWORD")?;
    mahalli_store::migrate(&db)
        .await
        .context("cannot prepare the database")?;
    let state = AppState {
        db,
        clock: Clock::system(),
        behind_proxy: false,
        whatsapp: None,
    };
    let people = shop::open(state, &password, OffsetDateTime::now_utc()).await?;
    println!(
        "The demo shop is ready: two branches and a month of sales.

Portal, at /owner
  Phone:    {}
  The manager of the first branch signs in with {}; both have the password that you gave.

Till, at /: sign in as the owner and link it to a branch. Then pick a name and type its pin:",
        shop::OWNER_PHONE,
        shop::MANAGER_PHONE,
    );
    for person in people {
        println!("  {} {}", person.pin, person.name);
    }
    Ok(())
}

/// An account cannot be deleted, so all that would stop the demo halfway is looked at first.
async fn check_room(db: &PgPool, beside_others: bool) -> anyhow::Result<()> {
    if !accounts::any(db).await.context("cannot look at the database")? {
        return Ok(());
    }
    for phone in [shop::OWNER_PHONE, shop::MANAGER_PHONE] {
        let phone = Phone::parse(phone).context("a phone of the demo")?;
        if users::has_phone(db, phone.as_str()).await? {
            bail!(
                "the demo is here already, or someone else has its phone {}",
                phone.as_str()
            );
        }
    }
    if !beside_others {
        bail!(
            "this database holds other accounts. If the demo belongs beside them: mahalli demo --beside-others"
        );
    }
    Ok(())
}
