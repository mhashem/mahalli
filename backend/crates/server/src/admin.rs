//! `mahalli admin create --name <name> --phone <phone>`: the only way to make a platform admin.
use std::env;

use anyhow::{Context, bail};
use mahalli_store::PgConnectOptions;

const USAGE: &str = "usage: mahalli admin create --name <name> --phone <phone>
The password is asked for, or taken from MAHALLI_ADMIN_PASSWORD. It is never an argument: other people on the
machine can read those.";

pub async fn run(database_url: &str) -> anyhow::Result<()> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let (name, phone) = match args[..] {
        ["admin", "create", "--name", name, "--phone", phone]
        | ["admin", "create", "--phone", phone, "--name", name] => (name, phone),
        _ => bail!(USAGE),
    };
    let password = password()?;
    // Not the setting itself in the error: it holds the password of the database.
    let options: PgConnectOptions = database_url.parse().ok().context("DATABASE_URL is wrong")?;
    let db = mahalli_store::pool(options, 1);
    mahalli_store::migrate(&db)
        .await
        .context("cannot prepare the database")?;
    mahalli_api::create_admin(&db, name, phone, &password).await?;
    println!("{name} can sign in now");
    Ok(())
}

fn password() -> anyhow::Result<String> {
    if let Ok(password) = env::var("MAHALLI_ADMIN_PASSWORD") {
        return Ok(password);
    }
    let typed = rpassword::prompt_password("Password: ").context("cannot ask for the password")?;
    if typed != rpassword::prompt_password("Again: ").context("cannot ask for the password")? {
        bail!("the two are not the same");
    }
    Ok(typed)
}
