use axum::Json;
use axum::extract::State;
use mahalli_domain::subscription::Status;
use mahalli_store::payments::{self, Offer};
use mahalli_store::platform::{self, AccountInfo, Wanted};
use serde::Serialize;

use super::accounts::needs_attention;
use super::billing::{Subscription, monthly};
use crate::auth::Platform;
use crate::branches::millis;
use crate::error::Result;
use crate::router::{Auth, Routes};
use crate::state::AppState;

pub fn routes() -> Routes {
    Routes::default().get("/admin/overview", Auth::Admin, overview)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct Overview {
    accounts: usize,
    branches: i64,
    devices: i64,
    devices_online: i64,
    trials: usize,
    late: usize,
    attention: usize,
    monthly_cents: i64,
    offer: Places,
}

#[derive(Serialize)]
struct Places {
    used: i32,
    limit: i32,
}

/// Added up here from every account, so the sums are made by the same rules as each account's own page.
async fn overview(State(app): State<AppState>, _: Platform) -> Result<Json<Overview>> {
    let now = app.clock.now();
    let all = platform::list(&app.db, &Wanted::default(), now).await?;
    let offer = payments::offer(&app.db).await?;
    Ok(Json(add_up(&all, &offer, millis(now))))
}

fn add_up(all: &[AccountInfo], offer: &Offer, now: i64) -> Overview {
    let standing = |status| {
        let there = |c: &&AccountInfo| Subscription::status(c, now) == status;
        all.iter().filter(there).count()
    };
    Overview {
        accounts: all.len(),
        branches: all.iter().map(|c| c.branches).sum(),
        devices: all.iter().map(|c| c.devices).sum(),
        devices_online: all.iter().map(|c| c.devices_online).sum(),
        trials: standing(Status::Trial),
        late: standing(Status::Late),
        attention: all.iter().filter(|c| needs_attention(c, now)).count(),
        monthly_cents: all.iter().filter_map(|c| monthly(c, now)).sum(),
        offer: Places {
            used: offer.taken,
            limit: offer.places,
        },
    }
}
