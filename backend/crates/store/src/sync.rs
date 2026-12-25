//! What a till sends: which events are new, which must wait, and which are refused.
use std::collections::HashMap;

use mahalli_domain::check::Rejection;
use mahalli_domain::event::{Body, ShopEvent};
use mahalli_domain::waiting::Waiting;
use sqlx::{PgConnection, PgPool};
use time::OffsetDateTime;
use uuid::Uuid;

use crate::devices::{self, Till};
use crate::{Error, Result, events};

/// One event of a call, as far as it could be read.
pub struct Incoming {
    pub id: Option<Uuid>,
    pub event: std::result::Result<ShopEvent, Rejection>,
}

pub struct Call {
    pub incoming: Vec<Incoming>,
    /// The number and the mark of the last event the till has; 0 and none for a new till.
    pub after: i64,
    pub after_mark: Option<Uuid>,
    /// What the till says about itself, for the portal.
    pub pending: i32,
    pub version: String,
    pub now: OffsetDateTime,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Verdict {
    /// Stored, now or earlier.
    Accepted,
    /// Too early for now: the till sends it again.
    Retry,
    /// Never. The text is for logs.
    Rejected(String),
}

/// Stores what is new in a call, all in one transaction, and says what became of each event, in their order.
/// Stops with `LogChanged`, and stores nothing, when the till has pulled from another log than this one.
pub async fn take(db: &PgPool, till: Till, call: &Call) -> Result<Vec<Verdict>> {
    let mut tx = db.begin().await?;
    check_same_log(&mut tx, till.branch_id, call).await?;
    let verdicts = if call.incoming.is_empty() {
        Vec::new()
    } else {
        store_new(&mut tx, till, &call.incoming).await?
    };
    devices::seen(&mut tx, till.device_id, call.now, call.pending, &call.version).await?;
    tx.commit().await?;
    Ok(verdicts)
}

async fn check_same_log(conn: &mut PgConnection, branch_id: Uuid, call: &Call) -> Result<()> {
    let same = match call.after_mark {
        _ if call.after == 0 => true,
        Some(mark) => events::is_at(conn, branch_id, call.after, mark).await?,
        None => false,
    };
    if same { Ok(()) } else { Err(Error::LogChanged) }
}

async fn store_new(conn: &mut PgConnection, till: Till, incoming: &[Incoming]) -> Result<Vec<Verdict>> {
    let last_seq = events::lock_soon(conn, till.branch_id).await?;
    let mut judge = Judge {
        known: find_known(conn, till, incoming).await?,
        waiting: Waiting::default(),
        new: Vec::new(),
    };
    let verdicts = incoming.iter().map(|x| judge.judge(x)).collect();
    events::add(conn, till.branch_id, last_seq, Some(till.device_id), &judge.new).await?;
    Ok(verdicts)
}

/// An event of the branch, and what decides whether this till may take it back.
#[derive(sqlx::FromRow)]
struct Known {
    id: Uuid,
    is_opening: bool,
    /// Made by this till, or by one that can no longer do it itself.
    is_ours: bool,
}

impl Known {
    const fn check_undo(&self) -> std::result::Result<(), &'static str> {
        if self.is_opening {
            Err("eventId: the opening of a branch stays")
        } else if self.is_ours {
            Ok(())
        } else {
            Err("eventId: made by another device")
        }
    }
}

/// What the branch already has of the events in a call, and of those they take back.
async fn find_known(
    conn: &mut PgConnection,
    till: Till,
    incoming: &[Incoming],
) -> Result<HashMap<Uuid, Known>> {
    let targets = incoming.iter().filter_map(|x| match x.event.as_ref().ok()?.body {
        Body::Undone { event_id } => Some(event_id),
        _ => None,
    });
    let ids: Vec<Uuid> = incoming.iter().filter_map(|x| x.id).chain(targets).collect();
    let known: Vec<Known> = sqlx::query_as(
        "select e.id, e.type = 'branchOpened' as is_opening,
           coalesce(d.id = $3 or d.revoked_at is not null, false) as is_ours
         from events e left join devices d on d.id = e.device_id
         where e.branch_id = $1 and e.id = any($2)",
    )
    .bind(till.branch_id)
    .bind(ids)
    .bind(till.device_id)
    .fetch_all(conn)
    .await?;
    Ok(known.into_iter().map(|k| (k.id, k)).collect())
}

/// Goes through a call in its order, because an event can take back one that came just before it.
struct Judge<'a> {
    known: HashMap<Uuid, Known>,
    waiting: Waiting<'a>,
    new: Vec<ShopEvent>,
}

impl<'a> Judge<'a> {
    fn judge(&mut self, incoming: &'a Incoming) -> Verdict {
        if incoming.id.is_some_and(|id| self.known.contains_key(&id)) {
            return Verdict::Accepted;
        }
        match &incoming.event {
            Ok(event) if self.waiting.holds(event) => self.wait(event),
            Ok(event) => self.judge_read(event),
            Err(Rejection::Ahead(event)) => self.wait(event),
            Err(why) => Verdict::Rejected(why.to_string()),
        }
    }

    fn judge_read(&mut self, event: &ShopEvent) -> Verdict {
        if let Body::Undone { event_id } = event.body {
            let target = self.known.get(&event_id).ok_or("eventId: no such event");
            if let Err(why) = target.and_then(Known::check_undo) {
                return Verdict::Rejected(why.to_owned());
            }
        }
        let known = Known {
            id: event.id,
            is_opening: matches!(event.body, Body::BranchOpened { .. }),
            is_ours: true,
        };
        self.known.insert(event.id, known);
        self.new.push(event.clone());
        Verdict::Accepted
    }

    fn wait(&mut self, event: &'a ShopEvent) -> Verdict {
        self.waiting.add(event);
        Verdict::Retry
    }
}
