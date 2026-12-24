//! A till for the tests of `/sync`: it keeps what it pulled, as the real one does.
use serde_json::{Value, json};

use crate::support::{Client, Reply, Server};

pub struct Till<'a> {
    pub id: String,
    pub log: Vec<Value>,
    client: Client<'a>,
}

impl<'a> Till<'a> {
    pub async fn enrol(server: &'a Server, owner: &Client<'_>, branch: &str) -> Self {
        let (id, token) = owner.enrol(branch).await;
        let client = server
            .guest()
            .without_header("x-mahalli")
            .with_header("authorization", &format!("Bearer {token}"));
        Self {
            id,
            log: Vec::new(),
            client,
        }
    }

    pub fn body(&self, events: &[Value]) -> Value {
        let last = self.log.last();
        json!({ "events": events, "after": last.map_or(json!(0), |x| x["seq"].clone()),
                "afterId": last.map(|x| &x["event"]["id"]), "pending": 0, "version": "1.0" })
    }

    /// One call as it is, without learning from the answer.
    pub async fn post(&self, body: Value) -> Reply {
        self.client.post("/sync", body).await
    }

    pub async fn post_text(&self, body: String) -> Reply {
        self.client.send("POST", "/sync", body.into()).await
    }

    /// Sends, and pulls until there is nothing more. Gives back the first answer.
    pub async fn sync(&mut self, events: &[Value]) -> Value {
        let first = self.call(events).await;
        let mut more = first["more"] == true;
        while more {
            more = self.call(&[]).await["more"] == true;
        }
        first
    }

    async fn call(&mut self, events: &[Value]) -> Value {
        let reply = self.post(self.body(events)).await;
        assert_eq!(reply.status, 200, "{}", reply.body);
        self.log
            .extend(reply.body["events"].as_array().unwrap().iter().cloned());
        reply.body
    }

    pub fn ids(&self) -> Vec<&str> {
        self.log
            .iter()
            .map(|x| x["event"]["id"].as_str().unwrap())
            .collect()
    }

    pub fn seqs(&self) -> Vec<i64> {
        self.log.iter().map(|x| x["seq"].as_i64().unwrap()).collect()
    }
}

/// A sale of three items for 3 dollars, the way a till writes it.
pub fn sale(server: &Server, n: u32) -> Value {
    let line =
        |i: u32| json!({ "itemId": format!("i{i}"), "name": "خبز عربي", "qty": 1, "price": 100, "cost": 60 });
    event(
        server,
        json!({ "type": "sold", "saleId": uuid::Uuid::new_v4(), "no": 1001 + n, "discount": 0, "total": 300,
                "lines": [line(n % 40), line(n % 40 + 1), line(n % 40 + 2)], "rate": 89_500, "pay": "usd",
                "customerId": null, "paidU": 500, "paidL": 0, "backU": 200, "backL": 0 }),
    )
}

pub fn event(server: &Server, mut body: Value) -> Value {
    body["id"] = json!(uuid::Uuid::new_v4());
    body["by"] = json!(uuid::Uuid::new_v4());
    body["at"] = json!(server.now_ms());
    body
}

pub fn id(event: &Value) -> &Value {
    &event["id"]
}
