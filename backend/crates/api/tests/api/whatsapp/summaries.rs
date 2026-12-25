use std::time::Duration;

use mahalli_domain::money::usd_text;
use mahalli_whatsapp::Message;
use serde_json::{Value, json};
use sqlx::PgPool;

use super::world::{World, sell};
use crate::support::{Client, PASSWORD, branch, manager};

const HOUR: Duration = Duration::from_secs(3600);

async fn choose(who: &Client<'_>, hour: Value) {
    let reply = who.patch("/me/summary", json!({ "hour": hour })).await;
    assert_eq!((reply.status, &reply.body["hour"]), (200, &hour));
    assert_eq!(who.get("/me/summary").await.body, json!({ "hour": hour }));
}

impl World {
    /// One round, and what came of it: to whom and with which words.
    async fn round(&self) -> Vec<(String, Vec<String>)> {
        self.whatsapp.queue_summaries().await;
        self.whatsapp.send_messages().await;
        let sent = self.sent.take().into_iter();
        sent.map(|(phone, message)| match message {
            Message::Summary { params } => (phone.as_str().to_owned(), params),
            Message::Text { body } => unreachable!("{body}"),
        })
        .collect()
    }
}

/// The tests begin at 10 in the morning in Beirut.
#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn it_goes_out_once_a_day_at_the_hour_that_each_chose(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let second = owner.create("/branches", branch("فرع تاني")).await;
    let broken = "update branches set name = E'فرع\\nتاني' where name = 'فرع تاني'";
    world.server.run(broken).await;
    sell(&world.server, &owner, &first, 1_234, 4).await;
    sell(&world.server, &owner, &second, 70_000, 0).await;
    owner.create("/users", manager("03 000 002", &[&first])).await;
    let manager = world.server.sign_in("03 000 002", &PASSWORD).await;
    assert_eq!(owner.get("/me/summary").await.body, json!({ "hour": null }));
    choose(&owner, json!(21)).await;
    choose(&manager, json!(22)).await;

    world.server.pass(11 * HOUR - Duration::from_secs(1));
    assert_eq!(world.round().await, []);
    world.server.pass(Duration::from_secs(1));
    let sent = world.round().await;
    assert_eq!(sent.len(), 1);
    let (phone, params) = &sent[0];
    assert_eq!(phone, "+9613000001");
    assert_eq!(params[..4], ["سامي", "2026-01-01", &usd_text(71_234), "2"]);
    for part in ["الفرع الأول", "فرع تاني", &usd_text(1_234), &usd_text(70_000)] {
        assert!(params[4].contains(part), "{part} is missing in {}", params[4]);
    }
    assert!(!params[4].contains('\n'), "Meta refuses a line break here");
    assert_eq!(world.round().await, []);

    world.server.pass(HOUR);
    let sent = world.round().await;
    assert_eq!(sent.len(), 1);
    assert_eq!(
        (sent[0].0.as_str(), &sent[0].1[2]),
        ("+9613000002", &usd_text(1_234))
    );
    assert!(!sent[0].1[4].contains("تاني"));
    world.server.pass(23 * HOUR);
    assert_eq!(world.round().await[0].1[1], "2026-01-02");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn two_servers_at_once_send_one(db: PgPool) {
    let world = World::new(db);
    for n in 1..=5 {
        let owner = world.server.owner(&format!("03 000 00{n}")).await;
        choose(&owner, json!(21)).await;
    }
    world.server.pass(11 * HOUR);
    let (a, b) = (world.whatsapp.clone(), world.whatsapp.clone());
    tokio::join!(a.queue_summaries(), b.queue_summaries());
    tokio::join!(a.send_messages(), b.send_messages());
    assert_eq!(world.sent.take().len(), 5);
    assert_eq!(world.round().await, []);
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn a_server_that_was_down_at_the_hour_sends_it_the_same_day(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    choose(&owner, json!(19)).await;
    // Down from before 19:00 until 23:30.
    world.server.pass(13 * HOUR + HOUR / 2);
    assert_eq!(world.round().await[0].1[1], "2026-01-01");
    // Down from then on, over all of the next evening: that one is left out.
    world.server.pass(25 * HOUR);
    assert_eq!(world.round().await, []);
    world.server.pass(19 * HOUR);
    assert_eq!(world.round().await[0].1[1], "2026-01-03");
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn in_the_morning_it_tells_of_yesterday(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    sell(&world.server, &owner, &owner.first_branch().await, 1_234, 4).await;
    choose(&owner, json!(8)).await;
    assert_eq!(
        world.round().await[0].1[1..3],
        ["2025-12-31".to_owned(), usd_text(0)]
    );
    world.server.pass(22 * HOUR);
    assert_eq!(
        world.round().await[0].1[1..3],
        ["2026-01-01".to_owned(), usd_text(1_234)]
    );
}

#[sqlx::test(migrator = "mahalli_store::MIGRATOR")]
async fn it_stops_when_they_say_so_or_are_turned_off(db: PgPool) {
    let world = World::new(db);
    let owner = world.server.owner("03 000 001").await;
    let first = owner.first_branch().await;
    let user = owner.create("/users", manager("03 000 002", &[&first])).await;
    let manager = world.server.sign_in("03 000 002", &PASSWORD).await;
    choose(&manager, json!(12)).await;
    choose(&owner, json!(12)).await;
    choose(&owner, Value::Null).await;
    owner
        .patch(&format!("/users/{user}"), json!({ "active": false }))
        .await;
    world.server.pass(5 * HOUR);
    assert_eq!(world.round().await, []);
    for hour in [json!(24), json!(-1), json!("9"), json!(1.5)] {
        let reply = owner.patch("/me/summary", json!({ "hour": hour })).await;
        reply.refused(400, "bad_request");
    }
    owner
        .patch("/me/summary", json!({}))
        .await
        .refused(400, "bad_request");
}
