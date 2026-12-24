//! `mahalli admin create --name <name> --phone <phone>`: the only way to make a platform admin.
use std::env;

use anyhow::{Context, bail};

const USAGE: &str = "usage: mahalli admin create --name <name> --phone <phone>
The password is asked for, or taken from MAHALLI_ADMIN_PASSWORD. It is never an argument: other people on the
machine can read those.";

/// Runs the command, if the program was started with it. `false` means it was started for something else.
pub async fn run(database_url: &str) -> anyhow::Result<bool> {
    let args: Vec<String> = env::args().skip(1).collect();
    let args: Vec<&str> = args.iter().map(String::as_str).collect();
    let (name, phone) = match args[..] {
        ["admin", "create", "--name", name, "--phone", phone]
        | ["admin", "create", "--phone", phone, "--name", name] => (name, phone),
        ["admin", ..] => bail!(USAGE),
        _ => return Ok(false),
    };
    let password = password()?;
    let db = mahalli_store::connect(database_url)
        .await
        .context("cannot prepare the database")?;
    mahalli_api::create_admin(&db, name, phone, &password).await?;
    println!("{name} can sign in now");
    Ok(true)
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
