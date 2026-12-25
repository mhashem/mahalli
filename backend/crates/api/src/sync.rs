//! `POST /sync`: takes what a till did, and gives it what the branch's other tills did.
use axum::Json;
use axum::extract::State;
use mahalli_domain::access::Role;
use mahalli_domain::check;
use mahalli_domain::subscription::{Status, status};
use mahalli_store::subscriptions::Subscription;
use mahalli_store::sync::{Call, Incoming, Verdict};
use mahalli_store::{devices::Till, events, subscriptions, sync, users};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use time::OffsetDateTime;
use uuid::Uuid;

use crate::auth::Device;
use crate::branches::millis;
use crate::error::{ApiError, Result};
use crate::extract::Input;
use crate::router::{Auth, Routes};
use crate::state::AppState;

const MOST_UP: usize = 500;
const MOST_DOWN: i64 = 1000;
const LONGEST_VERSION: usize = 40;

pub fn routes() -> Routes {
    Routes::default().post("/sync", Auth::Device, take)
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Sent {
    /// Each is read alone, so one that cannot be read does not stop the others.
    events: Vec<Box<RawValue>>,
    after: i64,
    after_mark: Option<Uuid>,
    pending: i64,
    version: String,
}

#[derive(Default, Serialize)]
struct Verdicts {
    accepted: Vec<Option<String>>,
    rejected: Vec<Refusal>,
    retry: Vec<Option<String>>,
}

#[derive(Serialize)]
struct Refusal {
    id: Option<String>,
    reason: String,
}

#[derive(Serialize)]
struct Answer {
    #[serde(flatten)]
    verdicts: Verdicts,
    events: Vec<Numbered>,
    more: bool,
    people: Vec<TillUser>,
    branch: Branch,
    subscription: Standing,
}

#[derive(Serialize)]
struct Numbered {
    seq: i64,
    mark: Uuid,
    event: Box<RawValue>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TillUser {
    id: Uuid,
    name: String,
    role: Role,
    pin_salt: String,
    pin_hash: String,
}

#[derive(Serialize)]
struct Branch {
    name: String,
}

#[derive(Serialize)]
struct Standing {
    status: Status,
}

async fn take(State(app): State<AppState>, device: Device, Input(sent): Input<Sent>) -> Result<Json<Answer>> {
    if sent.events.len() > MOST_UP || sent.after < 0 {
        return Err(ApiError::BadRequest("في شي ناقص أو مكتوب غلط"));
    }
    let now = app.clock.now();
    let till = Till {
        device_id: device.device_id,
        branch_id: device.branch_id,
    };
    let after = sent.after;
    let (ids, call) = read(sent, now);
    let verdicts = sync::take(&app.db, till, &call).await?;
    let page = events::page(&app.db, device.branch_id, after, MOST_DOWN).await?;
    let people = users::at_till(&app.db, device.branch_id).await?;
    let (name, paid) = subscriptions::at_till(&app.db, device.branch_id).await?;
    Ok(Json(Answer {
        verdicts: sort(ids, verdicts),
        events: page.events.into_iter().map(Numbered::from).collect(),
        more: page.more,
        people: people.into_iter().map(TillUser::from).collect(),
        branch: Branch { name },
        subscription: standing(paid, now),
    }))
}

/// The id as it was sent, to name the event by in the answer whatever else is wrong with it.
fn id_of(event: &RawValue) -> Option<String> {
    #[derive(Deserialize)]
    struct Named {
        id: String,
    }
    serde_json::from_str::<Named>(event.get())
        .ok()
        .map(|named| named.id)
}

/// The call, and the id to name each of its events by.
fn read(sent: Sent, now: OffsetDateTime) -> (Vec<Option<String>>, Call) {
    let mut ids = Vec::with_capacity(sent.events.len());
    let mut incoming = Vec::with_capacity(sent.events.len());
    for text in &sent.events {
        let event = check::read_text(text.get(), millis(now));
        // JSON may say a key twice: then the event has the last one
        let id = id_of(text).or_else(|| event.as_ref().ok().map(|e| e.id.to_string()));
        incoming.push(Incoming {
            id: id.as_deref().and_then(|id| id.parse().ok()),
            event,
        });
        ids.push(id);
    }
    let version = sent.version.chars().filter(|c| !c.is_control());
    let call = Call {
        incoming,
        after: sent.after,
        after_mark: sent.after_mark,
        pending: i32::try_from(sent.pending.max(0)).unwrap_or(i32::MAX),
        version: version.take(LONGEST_VERSION).collect(),
        now,
    };
    (ids, call)
}

fn sort(ids: Vec<Option<String>>, verdicts: Vec<Verdict>) -> Verdicts {
    let mut sorted = Verdicts::default();
    for (id, verdict) in ids.into_iter().zip(verdicts) {
        match verdict {
            Verdict::Accepted => sorted.accepted.push(id),
            Verdict::Retry => sorted.retry.push(id),
            Verdict::Rejected(reason) => sorted.rejected.push(Refusal { id, reason }),
        }
    }
    sorted
}

fn standing(paid: Subscription, now: OffsetDateTime) -> Standing {
    Standing {
        status: status(millis(paid.trial_ends), paid.paid_until.map(millis), millis(now)),
    }
}

impl From<events::Numbered> for Numbered {
    fn from(e: events::Numbered) -> Self {
        Self {
            seq: e.seq,
            mark: e.mark,
            event: e.event,
        }
    }
}

impl From<users::TillUser> for TillUser {
    fn from(u: users::TillUser) -> Self {
        Self {
            id: u.id,
            name: u.name,
            role: u.role,
            pin_salt: u.pin_salt,
            pin_hash: u.pin_hash,
        }
    }
}
