//! A branch with tills that send what we tell them to.
use mahalli_domain::check::Rejection;
use mahalli_domain::event::{Body, ShopEvent};
use mahalli_store::devices::{self, Till};
use mahalli_store::sync::{self, Call, Incoming, Verdict};
use mahalli_store::{Actor, branches};
use serde_json::{Value, json};
use sqlx::PgPool;
use time::OffsetDateTime;
use uuid::Uuid;

/// Midday of 2 January 2026, UTC.
pub const START: i64 = 1_767_355_200_000;

pub struct World {
    pub db: PgPool,
    pub actor: Actor,
    pub branch: Uuid,
}

impl World {
    pub async fn new(db: PgPool) -> Self {
        let (actor, branch) = crate::support::a_branch(&db).await;
        Self { db, actor, branch }
    }

    /// Another branch of the same account.
    pub async fn next(self) -> Self {
        let new = branches::NewBranch {
            name: "branch".into(),
            area: String::new(),
            opening: branches::Opening {
                rate: 89_500,
                open_u: 700,
                open_l: 0,
            },
        };
        let at = OffsetDateTime::from_unix_timestamp(START / 1000).unwrap();
        let branch = branches::create(&self.db, &self.actor, &new, None, at)
            .await
            .unwrap()
            .id;
        Self { branch, ..self }
    }

    pub async fn till(&self) -> Till {
        let token: [u8; 32] = rand::random();
        let device = devices::enrol(&self.db, &self.actor, self.branch, "till", &token)
            .await
            .unwrap();
        Till {
            device_id: device.id,
            branch_id: self.branch,
        }
    }

    pub async fn revoke(&self, till: Till) {
        devices::revoke(&self.db, &self.actor, till.device_id)
            .await
            .unwrap();
    }

    pub fn event(&self, body: Value) -> ShopEvent {
        self.event_at(START, body)
    }

    pub fn event_at(&self, at: i64, body: Value) -> ShopEvent {
        ShopEvent {
            id: Uuid::new_v4(),
            at,
            by: self.actor.user_id,
            body: serde_json::from_value(body).unwrap(),
        }
    }

    pub async fn send(&self, till: Till, events: &[ShopEvent]) -> Vec<Verdict> {
        let incoming = events
            .iter()
            .map(|e| Incoming {
                id: Some(e.id),
                event: Ok(e.clone()),
            })
            .collect();
        self.send_read(till, incoming).await
    }

    pub async fn send_read(&self, till: Till, incoming: Vec<Incoming>) -> Vec<Verdict> {
        let call = Call {
            incoming,
            after: 0,
            after_mark: None,
            pending: 0,
            version: String::new(),
            now: OffsetDateTime::now_utc(),
        };
        sync::take(&self.db, till, &call).await.unwrap()
    }

    /// Sends one event that must be taken, and gives it back.
    pub async fn taken(&self, till: Till, body: Value) -> ShopEvent {
        let event = self.event(body);
        let verdicts = self.send(till, std::slice::from_ref(&event)).await;
        assert_eq!(verdicts, [Verdict::Accepted], "{event:?}");
        event
    }

    pub async fn assert_adds_up(&self, about: &str) {
        crate::tables::assert_add_up(&self.db, self.branch, about).await;
    }

    pub async fn count(&self, sql: &'static str) -> i64 {
        sqlx::query_scalar(sql)
            .bind(self.branch)
            .fetch_one(&self.db)
            .await
            .unwrap()
    }
}

pub fn too_early(event: &ShopEvent) -> Incoming {
    Incoming {
        id: Some(event.id),
        event: Err(Rejection::Ahead(Box::new(event.clone()))),
    }
}

pub fn undone(event: &ShopEvent) -> Value {
    json!({ "type": "undone", "eventId": event.id })
}

pub fn item(id: &str, price: i64) -> Value {
    json!({ "type": "itemSaved", "item": { "id": id, "name": format!("item {id}"), "cat": "food", "price": price,
            "cost": price / 2, "min": 2, "barcode": "" } })
}

/// One piece of each item for 100 cents: cash, or a debt when there is a customer.
pub fn sale(sale_id: &str, items: &[&str], customer: Option<&str>) -> Value {
    let lines: Vec<Value> = items
        .iter()
        .map(|i| json!({ "itemId": i, "name": i, "qty": 1, "price": 100, "cost": 60 }))
        .collect();
    let total = 100 * i64::try_from(items.len()).unwrap();
    let (pay, paid) = if customer.is_some() {
        ("debt", 0)
    } else {
        ("usd", total)
    };
    json!({ "type": "sold", "saleId": sale_id, "no": 1001, "lines": lines, "discount": 0, "total": total,
            "rate": 89_500, "pay": pay, "customerId": customer, "paidU": paid, "paidL": 0, "backU": 0, "backL": 0 })
}

pub const fn is_sale(event: &ShopEvent) -> bool {
    matches!(event.body, Body::Sold(_))
}
