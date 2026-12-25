use std::time::Duration;

use reqwest::{Client, redirect};

/// Follows nobody elsewhere, because each call carries a key.
pub fn client(timeout: Duration) -> reqwest::Result<Client> {
    Client::builder()
        .timeout(timeout)
        .redirect(redirect::Policy::none())
        .build()
}
