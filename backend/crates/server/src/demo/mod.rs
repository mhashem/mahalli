//! `mahalli demo [--beside-others]`: a shop to look at, with two branches, people and a month of sales. All of it
//! goes through the same API that tills and the portal use, so it obeys every rule that a real shop does.
mod caller;
mod dice;
mod month;
mod shop;

use std::env;

use anyhow::{Context, bail};
use mahalli_api::{AppState, Clock};
use mahalli_domain::phone::Phone;
use mahalli_store::{PgPool, credentials, platform};
use time::OffsetDateTime;

use crate::{config, setting};

const USAGE: &str = "usage: mahalli demo [--beside-others]
Fills a demo account. Its password is made at random and printed, or taken from MAHALLI_DEMO_PASSWORD.
It refuses a database that holds other accounts, unless --beside-others says that this is meant.";

pub async fn run() -> anyhow::Result<()> {
    let args: Vec<String> = env::args().skip(2).collect();
    let beside_others = match args.iter().map(String::as_str).collect::<Vec<_>>()[..] {
        [] => false,
        ["--beside-others"] => true,
        _ => bail!(USAGE),
    };
    let given = setting("MAHALLI_DEMO_PASSWORD");
    let database = config::database_options(setting).map_err(anyhow::Error::msg)?;
    let db = mahalli_store::pool(database, 2);
    mahalli_store::migrate(&db)
        .await
        .context("cannot prepare the database")?;
    let now = OffsetDateTime::now_utc();
    check_room(&db, beside_others, now).await?;

    let random = || hex::encode(rand::random::<[u8; 12]>());
    let password = given.clone().unwrap_or_else(random);
    let state = AppState {
        db,
        clock: Clock::system(),
        behind_proxy: false,
    };
    let people = shop::open(state, &password, now)
        .await
        .context("the demo is not complete; start again with an empty database")?;
    println!(
        "The demo shop is ready: two branches and a month of sales.

Portal, at /owner
  Phone:    {}
  Password: {}
  The manager of the first branch signs in with {} and the same password.

Till, at /: sign in as the owner and link it to a branch. Then pick a name and type its pin:",
        shop::OWNER_PHONE,
        given.map_or(password, |_| "the one in MAHALLI_DEMO_PASSWORD".into()),
        shop::MANAGER_PHONE,
    );
    for person in people {
        println!("  {} {}", person.pin, person.name);
    }
    Ok(())
}

async fn check_room(db: &PgPool, beside_others: bool, now: OffsetDateTime) -> anyhow::Result<()> {
    let phone = Phone::parse(shop::OWNER_PHONE).context("the phone of the demo")?;
    if credentials::by_phone(db, phone.as_str()).await?.is_some() {
        bail!(
            "the demo is here already; its owner has the phone {}",
            phone.as_str()
        );
    }
    let any = platform::Wanted {
        limit: Some(1),
        ..platform::Wanted::default()
    };
    if !beside_others && !platform::list(db, &any, now).await?.is_empty() {
        bail!(
            "this database holds other accounts. If the demo belongs beside them: mahalli demo --beside-others"
        );
    }
    Ok(())
}
