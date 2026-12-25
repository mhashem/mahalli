use std::time::Duration;

use reqwest::{Client, redirect};

/// Follows nobody elsewhere, because each call carries a key.
pub fn client(timeout: Duration) -> reqwest::Result<Client> {
    Client::builder()
        .timeout(timeout)
        // Shorter, so that a server nobody reaches is told from one that is slow to answer.
        .connect_timeout(timeout / 2)
        .redirect(redirect::Policy::none())
        .build()
}
